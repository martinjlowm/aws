import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { App } from '@martinjlowm/aws-constructs';
import { organizationIdentifiersSchema, parse } from '@martinjlowm/aws-organization';
import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import type { ICertificate } from 'aws-cdk-lib/aws-certificatemanager';
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  HeadersFrameOption,
  HeadersReferrerPolicy,
  PriceClass,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront';
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { AaaaRecord, ARecord, type IHostedZone, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { BucketDeployment, CacheControl, Source } from 'aws-cdk-lib/aws-s3-deployment';

import { DOMAIN } from './dns';

const org = parse(process.env.AWS_ORG, organizationIdentifiersSchema);

/** What `just build` writes in a checkout of `waterline` beside this repository. */
const SIBLING_BUNDLE = join(import.meta.dir, '..', '..', '..', '..', 'waterline', 'app', 'dist');
const BUNDLE = process.env.WATERLINE_BUNDLE
  ? resolve(process.env.WATERLINE_BUNDLE)
  : SIBLING_BUNDLE;

/** Files whose name stays the same when their content changes. Trunk hashes the others. */
const STABLE_NAMES = ['index.html', 'favicon.svg', 'watering.json'];

/**
 * The inline script that Trunk writes to start the WebAssembly module.
 *
 * Its hash changes with every build, so it is read out of the bundle. The browser hashes the
 * exact text between the tags, whitespace included.
 */
function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map(([, body]) => body)
    .filter((body) => body.trim().length > 0)
    .map((body) => `'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
}

/** Google's entries are the ones its CSP guide for Identity Services lists. */
function contentSecurityPolicy(html: string): string {
  return [
    "default-src 'none'",
    `script-src 'self' 'wasm-unsafe-eval' ${inlineScriptHashes(html).join(' ')} https://accounts.google.com/gsi/client`,
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://openidconnect.googleapis.com https://my-api.plantnet.org",
    'frame-src https://accounts.google.com/gsi/',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

interface SiteProps {
  region: string;
  /** The delegated zone this application answers for, from the DNS stack. */
  zone: IHostedZone;
  /** The certificate for it, which CloudFront reads from us-east-1. */
  certificate: ICertificate;
}

/** A private bucket, and the distribution that reads it. Plants never reach this account. */
export class Site extends Stack {
  constructor(app: App, id: string, props: SiteProps) {
    super(app, `${id}-site`, {
      env: { region: props.region, account: org.accounts.waterlineWeb },
      // The zone and the certificate are declared in us-east-1 and read here.
      crossRegionReferences: true,
    });

    const bucket = new Bucket(this, 'bucket', {
      bucketName: `${this.account}-${this.region}-waterline`,
      encryption: BucketEncryption.S3_MANAGED,
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      // A rebuild produces everything in here again.
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const headers = new ResponseHeadersPolicy(this, 'headers', {
      responseHeadersPolicyName: `${id}-headers`,
      securityHeadersBehavior: {
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: HeadersFrameOption.DENY, override: true },
        // Google and Pl@ntNet both check which origin calls them.
        referrerPolicy: {
          referrerPolicy: HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(365),
          includeSubdomains: true,
          override: true,
        },
        contentSecurityPolicy: {
          contentSecurityPolicy: contentSecurityPolicy(
            readFileSync(join(BUNDLE, 'index.html'), 'utf8'),
          ),
          override: true,
        },
      },
      customHeadersBehavior: {
        customHeaders: [
          {
            header: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=()',
            override: true,
          },
          // The consent window reports back to the page that opened it.
          {
            header: 'Cross-Origin-Opener-Policy',
            value: 'same-origin-allow-popups',
            override: true,
          },
        ],
      },
    });

    const distribution = new Distribution(this, 'distribution', {
      domainNames: [DOMAIN],
      certificate: props.certificate,
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: headers,
        compress: true,
      },
      priceClass: PriceClass.PRICE_CLASS_100,
    });

    const target = RecordTarget.fromAlias(new CloudFrontTarget(distribution));
    new ARecord(this, 'alias', { zone: props.zone, target });
    new AaaaRecord(this, 'alias-v6', { zone: props.zone, target });

    const hashed = new BucketDeployment(this, 'hashed', {
      sources: [Source.asset(BUNDLE, { exclude: STABLE_NAMES })],
      destinationBucket: bucket,
      prune: false,
      cacheControl: [CacheControl.maxAge(Duration.days(365)), CacheControl.immutable()],
    });

    const stable = new BucketDeployment(this, 'stable', {
      sources: [
        Source.asset(BUNDLE, { exclude: ['*', ...STABLE_NAMES.map((path) => `!${path}`)] }),
      ],
      destinationBucket: bucket,
      distribution,
      distributionPaths: ['/', ...STABLE_NAMES.map((path) => `/${path}`)],
      prune: false,
      cacheControl: [CacheControl.noCache()],
    });
    // index.html names the hashed files, so they are in the bucket before it is.
    stable.node.addDependency(hashed);
  }
}
