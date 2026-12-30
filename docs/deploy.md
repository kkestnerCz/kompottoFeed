# Upload with GitHub Actions

`.github/workflows/deploy.yml` builds the app and uploads it on every push to `main`. Without the secrets below it uploads nothing.

1. **On your hosting,** make the folder with the random name and an FTP account **locked to that folder**. Then the folder name never has to be on GitHub.
2. **On GitHub,** open your repo's Settings → Secrets and variables → Actions → New repository secret, and add:

   | Secret | Value |
   | --- | --- |
   | `FTP_SERVER` | the FTP server name, without `ftp://` |
   | `FTP_USERNAME` | the new FTP account |
   | `FTP_PASSWORD` | its password |
   | `FTP_SERVER_DIR` | only if the account is not locked to the folder: the path to it, ending with `/` |

3. Open Actions → Deploy → Run workflow.
4. Finish the setup in the browser: [install.md](install.md), step 3.

The upload changes only files it uploaded itself. Your password file, posts and likes are made on the server and stay there. Nothing personal is ever in the repo, so it can be public.
