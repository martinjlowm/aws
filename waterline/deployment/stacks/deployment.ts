import type { App } from '@martinjlowm/aws-constructs';
import { organizationIdentifiersSchema, parse } from '@martinjlowm/aws-organization';
import { CfnOutput, DefaultStackSynthesizer, Duration, Stack } from 'aws-cdk-lib';
import {
  OpenIdConnectPrincipal,
  OpenIdConnectProvider,
  PolicyStatement,
  Role,
} from 'aws-cdk-lib/aws-iam';

const org = parse(process.env.AWS_ORG, organizationIdentifiersSchema);

const GITHUB = 'token.actions.githubusercontent.com';

/**
 * The `sub` claim of a push to `main` in `martinjlowm/waterline`.
 *
 * 110860 is the immutable ID of the `martinjlowm` account, so nobody who takes over the
 * name can match this. The wildcard covers only the numeric ID of the repository.
 */
const SUBJECT = 'repo:martinjlowm@110860/waterline@*:ref:refs/heads/main';

/** What `cdk deploy` assumes. Waterline has no container images, so that role is absent. */
const BOOTSTRAP_ROLES = ['deploy-role', 'file-publishing-role', 'lookup-role'];

interface DeploymentProps {
  region: string;
}

/**
 * The door GitHub Actions comes in through, without a stored key.
 *
 * The workflow never deploys this stack. A push to `waterline` can change the site and not
 * the policy that decides who can change it.
 */
export class Deployment extends Stack {
  constructor(app: App, id: string, props: DeploymentProps) {
    super(app, `${id}-deployment`, {
      env: { region: props.region, account: org.accounts.waterlineWeb },
    });

    const github = new OpenIdConnectProvider(this, 'github', {
      url: `https://${GITHUB}`,
      clientIds: ['sts.amazonaws.com'],
    });

    const role = new Role(this, 'role', {
      roleName: 'WaterlineDeployment',
      description: 'Assumed by the main branch of martinjlowm/waterline to run cdk deploy',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new OpenIdConnectPrincipal(github, {
        StringEquals: { [`${GITHUB}:aud`]: 'sts.amazonaws.com' },
        StringLike: { [`${GITHUB}:sub`]: SUBJECT },
      }),
    });

    const qualifier = DefaultStackSynthesizer.DEFAULT_QUALIFIER;
    role.addToPolicy(
      new PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: BOOTSTRAP_ROLES.map(
          (name) => `arn:aws:iam::${this.account}:role/cdk-${qualifier}-${name}-${this.account}-*`,
        ),
      }),
    );

    new CfnOutput(this, 'role-arn', {
      value: role.roleArn,
      description: 'AWS_DEPLOY_ROLE_ARN in the Actions variables of martinjlowm/waterline',
    });
  }
}
