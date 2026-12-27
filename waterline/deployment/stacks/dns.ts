import { type App, DelegatedZone } from '@martinjlowm/aws-constructs';
import { organizationIdentifiersSchema, parse } from '@martinjlowm/aws-organization';
import { Stack } from 'aws-cdk-lib';
import type { Certificate } from 'aws-cdk-lib/aws-certificatemanager';
import type { PublicHostedZone } from 'aws-cdk-lib/aws-route53';

const org = parse(process.env.AWS_ORG, organizationIdentifiersSchema);

/** Where the application is served. */
export const DOMAIN = 'waterline.martinjlowm.dk';

/** The subdomain and its certificate, in the one region CloudFront reads certificates from. */
export class Dns extends Stack {
  readonly zone: PublicHostedZone;
  readonly certificate: Certificate;

  constructor(app: App, id: string) {
    super(app, `${id}-dns`, {
      env: { region: 'us-east-1', account: org.accounts.waterlineWeb },
      crossRegionReferences: true,
    });

    const delegated = new DelegatedZone(this, 'waterline', {
      domainName: DOMAIN,
      domainsAccountId: org.accounts.domains,
      certificate: true,
    });

    this.zone = delegated.zone;
    // `certificate: true` above is what makes this defined.
    this.certificate = delegated.certificate!;
  }
}
