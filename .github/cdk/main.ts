import {
  App,
  checkoutV7,
  configureAwsCredentialsV6,
  expression,
  Job,
  RunnerLabel,
  Stack,
  setupBunV2,
  setupNodeV6,
  Workflow,
} from '@factbird/cdkactions';

const { and, eq, github, neq, secrets, vars } = expression;

const checkout = checkoutV7.pinned('3d3c42e5aac5ba805825da76410c181273ba90b1', 'v7.0.1');
const setupNode = setupNodeV6.pinned('249970729cb0ef3589644e2896645e5dc5ba9c38', 'v6.5.0');
const setupBun = setupBunV2.pinned('0c5077e51419868618aeaa5fe8019c62421857d6', 'v2.2.0');
const configureAwsCredentials = configureAwsCredentialsV6.pinned(
  '789683517d297d8e6dae7a179e3ab5483a61a739',
  'v6.3.3',
);

// The validation workflow that App adds runs the Yarn 1 of the runner, which refuses to work
// under this repository's `packageManager`. The `validate` workflow below checks the same.
const app = new App({ outdir: '../workflows', createValidateWorkflow: false });
const stack = new Stack(app, 'aws');

const install = [
  checkout({ id: 'checkout', name: 'Check out', with: { persistCredentials: false } }),
  setupNode({ id: 'setup-node', name: 'Install Node', with: { nodeVersion: '24' } }),
  setupBun({ id: 'setup-bun', name: 'Install Bun', with: { bunVersion: '1.3.13' } }),
  { name: 'Install dependencies', run: 'corepack enable\nyarn install --immutable' },
];

const validate = new Workflow(stack, 'validate', {
  name: 'Validate workflows',
  on: { push: { branches: ['master'] }, pullRequest: {} },
  permissions: { contents: 'read' },
});

new Job(validate, 'validate', {
  name: 'Validate workflows',
  runsOn: RunnerLabel.UBUNTU_LATEST,
  timeoutMinutes: 10,
  steps: [
    ...install,
    {
      name: 'Compare the workflows with their source',
      run: 'yarn workspace @martinjlowm/aws-workflows synth\ngit add --intent-to-add .github/workflows\ngit diff --exit-code .github/workflows',
      env: { GITHUB_TOKEN: github.token },
    },
  ],
});

const waterline = new Workflow(stack, 'waterline', {
  name: 'Deploy Waterline',
  on: {
    push: {
      branches: ['master'],
      paths: ['waterline/**', 'constructs/**', 'yarn.lock'],
    },
    workflowDispatch: {},
  },
  permissions: { contents: 'read' },
});

new Job(waterline, 'deploy', {
  name: 'Deploy to AWS',
  runsOn: RunnerLabel.UBUNTU_LATEST,
  timeoutMinutes: 30,
  // The role trusts only this branch. The variable is empty until the AWS account exists.
  if: and(eq(github.ref, 'refs/heads/master'), neq(vars.WATERLINE_DEPLOY_ROLE_ARN, '')),
  permissions: { contents: 'read', idToken: 'write' },
  concurrency: { group: 'waterline', cancelInProgress: false },
  steps: [
    ...install,
    configureAwsCredentials({
      id: 'credentials',
      name: 'Assume the deployment role',
      with: { awsRegion: 'eu-west-1', roleToAssume: vars.WATERLINE_DEPLOY_ROLE_ARN },
    }),
    {
      name: 'Deploy',
      workingDirectory: 'waterline',
      run: 'yarn cdk deploy waterline-dns waterline-site --require-approval never',
      env: { AWS_ORG: secrets.AWS_ORG },
    },
  ],
});

app.synth();
