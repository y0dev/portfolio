# Put the dashboard online

To keep it off the internet instead, [run it on your NAS](nas/README.md). That needs only step 4 of this guide.

This guide creates three things: a sign-in page (Cloudflare Access), a GitHub App, and a second Cloudflare Worker. Plan about an hour. The public site keeps running as it is, and [you can undo everything](#undo-everything).

Until every setting is in place, the dashboard refuses all requests, so it's safe to stop halfway.

**Cost:** $0. Cloudflare asks for payment details when you turn on Zero Trust, also for the Free plan, and says you won't be charged ([source](https://developers.cloudflare.com/cloudflare-one/setup/)). The Free plan covers 50 users.

**Before you start**

- Turn on two-factor authentication for both Cloudflare and GitHub. Your Cloudflare login will open the dashboard.
- Release `dev` to `master`. It contains a fix without which new entries show a date one day early.
- Check out the latest `dev`, then run `npm ci` in the repository root and again in `dashboard`.

Run all commands below in the `dashboard` folder.

You will collect these values along the way:

| Value | From | Where it goes |
| --- | --- | --- |
| `ACCESS_TEAM_DOMAIN` | Step 2 | `wrangler.toml` |
| `ACCESS_AUD` | Step 3 | `wrangler.toml` |
| `GITHUB_APP_ID` | Step 4 | `wrangler.toml` |
| `GITHUB_INSTALLATION_ID` | Step 4 | `wrangler.toml` |
| `ALLOWED_EMAIL` | The email of your Cloudflare login | Secret, step 5 |
| `GITHUB_PRIVATE_KEY` | Step 4 | Secret, step 5 |

The first four only identify things and don't give access, so they can be in this public repository. Never commit the two secrets.

## 1. Create the Worker

```bash
npx wrangler login
npm run deploy
```

The first command opens your browser to sign in to Cloudflare. The second one prints the dashboard's address, which should be `https://portfolio-dashboard.devdoesit17.workers.dev`.

**Check:** the address shows `Sign-in isn't set up`.

If the deployment is refused because of `ratelimits`, stop. Cloudflare doesn't say whether that feature is in the free plan, and the dashboard needs a replacement for it before going online.

## 2. Turn on Zero Trust

1. In the [Cloudflare dashboard](https://dash.cloudflare.com), select **Zero Trust**.
2. Choose a team name. It becomes part of the sign-in address, which anyone can see.
3. Choose the **Free** plan and enter your payment details.
4. Your team domain is `https://<team-name>.cloudflareaccess.com`. This is `ACCESS_TEAM_DOMAIN`, with `https://` and without a slash at the end. You can find the name later under **Settings > Team name and domain**.

New accounts sign in with their Cloudflare login, limited to members of your account. If Zero Trust was already on, look under **Integrations > Identity providers**: you need **Cloudflare**, with **Restrict to account members** on.

## 3. Put sign-in in front of the dashboard

1. Go to **Workers & Pages > portfolio-dashboard > Access**. Make sure it isn't `portfolio`, which would lock visitors out of your public site.
2. Select **Protect this Worker behind Access**, then **All traffic**.
3. Under **Authentication policy**, choose **Cloudflare account**.
4. Select **Apply Access**.
5. Go to **Zero Trust > Access controls > Applications** and select **Edit** for the dashboard. Under **Additional settings**, copy the **Application Audience (AUD) Tag**. This is `ACCESS_AUD`.

The policy lets in every member of your Cloudflare account. The dashboard then checks for your email address itself. To have Access check it too, give the application a policy with action **Allow** and the rule **Include > Emails** with your address, and remove the **Cloudflare account** policy.

**Check:** in a private window, the address now asks you to sign in. After you do, it still shows `Sign-in isn't set up`.

## 4. Create the GitHub App

This lets the dashboard save drafts and open pull requests in this repository, and nowhere else.

1. On GitHub, open **Settings > Developer settings > GitHub Apps** and select **New GitHub App**.
2. Fill in:
   - **GitHub App name:** anything unique on GitHub, up to 34 characters. It is public and appears on your drafts and pull requests.
   - **Homepage URL:** `https://github.com/y0dev/portfolio`
   - **Webhook:** turn off **Active**.
3. Under **Repository permissions**, set these three and leave the rest on **No access**. GitHub adds read-only **Metadata** itself.
   - **Checks:** Read-only
   - **Contents:** Read & write
   - **Pull requests:** Read & write
4. Under **Where can this GitHub App be installed?**, choose **Only on this account**, then select **Create GitHub App**.
5. Copy the **App ID** from the app's settings page, not the Client ID. This is `GITHUB_APP_ID`.
6. Select **Install App**, then **Install** next to your account. Choose **Only select repositories**, pick `portfolio`, and select **Install**.
7. The page you land on has an address like `github.com/settings/installations/12345678`. The number at the end is `GITHUB_INSTALLATION_ID`.
8. Go back to the app's settings. Under **Credentials > Key pairs**, select **New key**. A `.pem` file downloads. Keep it out of this repository, and treat it like a password.

## 5. Enter the settings

1. Fill in the four values in `wrangler.toml`, under `[vars]`.
2. Publish them:

   ```bash
   npm run deploy
   ```

3. Store your email address. The command asks for it:

   ```bash
   npx wrangler secret put ALLOWED_EMAIL
   ```

4. Store the GitHub key. Replace the path, and keep the forward slashes. GitHub's file has a different format from the one the Worker needs, so this converts it on the way without saving a copy. It works in PowerShell and Bash:

   ```bash
   node -p "crypto.createPrivateKey(fs.readFileSync('C:/path/to/key.pem')).export({type:'pkcs8',format:'pem'})" | npx wrangler secret put GITHUB_PRIVATE_KEY
   ```

5. Delete the `.pem` file. You can always create a new key.
6. Commit `wrangler.toml` through a pull request into `dev`. Otherwise the next deployment from another copy would clear the four values, and the dashboard would refuse everyone.

**Check:** the address shows your articles and notes.

## 6. Check that others are kept out

- In a private window, open the address, and the address followed by `/api/content`. Both must ask you to sign in and show no content.
- If you know someone with a Cloudflare account, ask them to try. They must not get in.
- Open the dashboard, press F12, and paste this into the **Console**. It sends 45 empty requests that change nothing:

  ```js
  for (let i = 0; i < 45; i++) console.log((await fetch("/api/draft", { method: "POST", body: "{}" })).status);
  ```

  You should see `400`, turning into `429` after about 30. The count is approximate. Without any `429`, the limit on rapid changes doesn't work and needs fixing.

## 7. Publish a first entry

Pick something you want to keep, because the dashboard can't delete published entries. Drafts are public too, since the repository is.

- [ ] Select **New** and write an article with an uploaded image.
- [ ] Check the preview, then select **Save draft**. A branch `content/articles/<slug>` appears on GitHub.
- [ ] Reload the page. The text and image are still there.
- [ ] Select **Open pull request**. The checks start within a minute.
- [ ] Open **Preview on the site** and compare it with the dashboard's preview.
- [ ] Merge the pull request on GitHub.
- [ ] Wait until the dashboard says the entry is live, then open the live page.
- [ ] In Cloudflare, open **portfolio-dashboard** and look at its CPU time. The free plan allows 10 ms per request. Loading the list and uploading a large image need the most.

## When something doesn't work

| You see | Likely cause |
| --- | --- |
| `Sign-in isn't set up` | `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` or `ALLOWED_EMAIL` is missing |
| `Sign in first` | Access isn't on for this Worker |
| `Sign in again`, every time | `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` is wrong |
| `This account can't use the dashboard` | `ALLOWED_EMAIL` differs from your Cloudflare login's email |
| `Something went wrong` | Run `npx wrangler tail`, then try again. `401` for `access_tokens` means a wrong key, `404` a wrong App ID or installation ID, and `403` or `422` a missing permission |
| Saving fails with a message about `workflows` | A file in `.github/workflows` changed on `master` after the draft began. Update the draft's branch on GitHub |
| Error 1102 | The request took more CPU time than the free plan allows |

## Keeping it running

- **Updates:** merging doesn't update the dashboard. After changes to it, run `npm ci` and `npm run deploy` from an up-to-date `dev`.
- **Going back:** `npx wrangler rollback` returns to the previous version.
- **Sign-in time:** you stay signed in for 24 hours by default. Change it under **Zero Trust > Access controls > Applications > Edit > Overview**.

**If the GitHub key may have leaked,** delete it right away under **Credentials > Key pairs**. GitHub makes you create a new one first if it's the only key. Store the new key as in step 5. Someone with the key could change any branch that isn't protected, and could merge a pull request into `master` once its checks pass.

**If someone else may be signed in as you,** change your Cloudflare password. Then go to **Zero Trust > Access controls > Applications > Edit** and select **Revoke existing tokens**.

## Undo everything

1. Run `npx wrangler delete` in the `dashboard` folder. Check that it names `portfolio-dashboard`.
2. Delete the dashboard's application in **Zero Trust > Access controls > Applications**.
3. Delete the GitHub App in its settings.

Your content stays: it's all in this repository.

## Sources

Written on December 31, 2026. Names of buttons may change.

- Cloudflare: [Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/), [Zero Trust setup](https://developers.cloudflare.com/cloudflare-one/setup/), [Cloudflare login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/cloudflare/), [checking tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [plans](https://www.cloudflare.com/plans/zero-trust-services/), [Worker limits](https://developers.cloudflare.com/workers/platform/limits/), [rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
- GitHub: [creating an app](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app), [installing it](https://docs.github.com/en/apps/using-github-apps/installing-your-own-github-app), [private keys](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/managing-private-keys-for-github-apps), [permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps)
