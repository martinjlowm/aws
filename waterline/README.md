# Waterline on AWS

The hosting for [Waterline](https://github.com/martinjlowm/waterline), served at
**waterline.martinjlowm.dk**. That repository builds the page and releases it as a package.
This project pins one release, configures it and deploys it. It holds three stacks in the
`waterline-web` account, and no compute.

---

## How-to guides

### Deploy for the first time

You need the management account assumed.

1. Create the account and read it back.

   ```sh
   just deploy organization
   direnv reload
   ```

2. Set `googleClientId` in `config.json`. The README of `martinjlowm/waterline` says how to
   create it.

3. Deploy all three stacks.

   ```sh
   assume aws-hom-wat
   just deploy waterline
   ```

4. In the Actions settings of this repository, set the variable `WATERLINE_DEPLOY_ROLE_ARN`
   to the output of `waterline-deployment`. Set the secret `AWS_ORG` to the output of
   `just org`.

From now on, a merge that changes `waterline/`, `constructs/` or `yarn.lock` deploys the site.

### Deploy a new version of the application

1. Change the version twice in the `@martinjlowm/waterline` URL in `package.json`.
2. Run `yarn install`, which records the checksum of the package in `yarn.lock`.
3. Merge both files.

### Change who can deploy

Change `deployment/stacks/deployment.ts`, merge it, and deploy it yourself with
`just deploy waterline waterline-deployment`.

### Change the workflow

Change `.github/cdk/main.ts`, run `just synth-workflows` and commit both.

---

## Reference

| Stack | Region | Holds | Deployed by |
|---|---|---|---|
| `waterline-deployment` | eu-west-1 | The GitHub OpenID Connect provider and the `WaterlineDeployment` role | A person |
| `waterline-dns` | us-east-1 | The delegated zone and the certificate | CI |
| `waterline-site` | eu-west-1 | The bucket, the distribution and its records | CI |

`config.json` holds `googleClientId`. The page downloads this file, so the value is public. While
it is empty, sign-in is off in the page.

| Actions setting | Kind | Value |
|---|---|---|
| `WATERLINE_DEPLOY_ROLE_ARN` | Variable | The output of `waterline-deployment`. The deploy job is skipped while it is empty |
| `AWS_ORG` | Secret | The JSON that `just org` prints |

---

## Explanation

### Why the application is a pinned package

A release changes nothing here until someone pins it. The lock file holds the checksum of the
package, so what was reviewed is what the workflow uploads.

### Why CI does not deploy its own role

The workflow names the two stacks it deploys. A normal push therefore never changes who can
deploy. This guards against accidents, not against an attacker who controls `master`: the CDK
bootstrap roles are powerful inside this account. The account holds nothing but this site.
