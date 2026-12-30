# Put it on your hosting

1. **Make a folder with a random name**, for example `q7m2xk9d4t`. This one makes a name for you:

   ```
   node -e "console.log('k'+require('crypto').randomBytes(6).toString('hex'))"
   ```

   The name keeps bots from stumbling on the feed. Your password is what protects it.

2. **Upload the app into it.** Either unpack `kompotto-feed.zip` from the Releases page, or run `npm ci && npm run build` and upload everything in `dist/`. Don't miss the hidden file `.htaccess`. [GitHub can do the upload for you](deploy.md).

3. **Open `https://your-site.example/<folder>/install.php`** and follow the page. It asks for a code from the file `setup-code.php`, which you can see only by FTP or in your hosting's file manager. So nobody else can finish the setup before you.

4. **Copy the AI key** the page shows at the end. You need it to [connect your AI](connect-ai.md).

5. On your phone, open the feed and choose **Add to Home Screen**.

## Good to know

- **Always use https**, or your password travels unprotected.
- **Don't write the folder name in `robots.txt`**: everyone can read that file. The app already tells search engines to stay away.
- **Forgot the password?** Delete `config.php` by FTP and open `install.php` again. It makes a new, empty data folder. To get your old data back, copy the contents of the old `data-…` folder into the new one.
- **Backup:** download the `data-…` folder.
- **Update:** upload the new version over the old one. Your data stays.
