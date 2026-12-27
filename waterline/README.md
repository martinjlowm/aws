# Waterline on AWS

The hosting for [Waterline](https://github.com/martinjlowm/waterline), served at
**waterline.martinjlowm.dk**. The application is in its own repository. This project holds
three stacks in the `waterline-web` account, and no compute.

---

## How-to guides

### Deploy for the first time

You need the management account assumed, and a checkout of `waterline` beside this one.

1. Create the account and read it back.

   ```sh
   just deploy organization
   direnv reload
   ```

2. Build the application.

   ```sh
   (cd ../waterline && direnv exec . just build)
   ```

3. Deploy all three stacks.

   ```sh
   assume aws-hom-wat
   just deploy waterline
   ```

4. In the Actions settings of `martinjlowm/waterline`, set the variable `AWS_DEPLOY_ROLE_ARN`
   to the output of `waterline-deployment`. Set the secret `AWS_ORG` to the output of
   `just org`.

From now on, each push to `main` in `waterline` deploys the site.

### Change the hosting

Merge the change here, then run the CI workflow of `waterline` by hand. It checks out
`master` of this repository. If you change `waterline-deployment`, deploy it yourself with
`just deploy waterline waterline-deployment`.

---

## Reference

| Stack | Region | Holds | Deployed by |
|---|---|---|---|
| `waterline-deployment` | eu-west-1 | The GitHub OpenID Connect provider and the `WaterlineDeployment` role | A person |
| `waterline-dns` | us-east-1 | The delegated zone and the certificate | CI |
| `waterline-site` | eu-west-1 | The bucket, the distribution and its records | CI |

`WATERLINE_BUNDLE` names the directory to upload. It defaults to `../waterline/app/dist`,
beside this repository.

---

## Explanation

### Why the trust policy has numbers in it

GitHub puts the numeric owner and repository IDs in the subject of every repository created
after July 15, 2026. The policy pins the owner ID, which nobody can take over with the name.

### Why CI does not deploy its own role

The workflow names the two stacks it deploys. A normal push therefore never changes who can
deploy. This guards against accidents, not against an attacker who controls `main`: the CDK
bootstrap roles are powerful inside this account. The account holds nothing but this site.
