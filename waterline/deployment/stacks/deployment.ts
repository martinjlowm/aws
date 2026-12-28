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
 * The `sub` claim of a workflow run on `master` in this repository.
 *
 * GitHub adds numeric IDs to this claim only for repositories created after July 15, 2026.
 */
const SUBJECT = 'repo:martinjlowm/aws:ref:refs/heads/master';

/** What `cdk deploy` assumes. Waterline has no container images, so that role is absent. */
const BOOTSTRAP_ROLES = ['deploy-role', 'file-publishing-role', 'lookup-role'];

interface DeploymentProps {
  region: string;
}

/**
 * The door GitHub Actions comes in through, without a stored key.
 *
 * The workflow never deploys this stack, so a merge alone cannot change who can deploy.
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
      description: 'Assumed by the master branch of martinjlowm/aws to run cdk deploy',
      maxSessionDuration: Duration.hours(1),
      assumedBy: new OpenIdConnectPrincipal(github, {
        StringEquals: {
          [`${GITHUB}:aud`]: 'sts.amazonaws.com',
          [`${GITHUB}:sub`]: SUBJECT,
        },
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
      description: 'WATERLINE_DEPLOY_ROLE_ARN in the Actions variables of martinjlowm/aws',
    });
  }
}
