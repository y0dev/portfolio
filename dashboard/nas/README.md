# Run the dashboard on your NAS

The dashboard runs in a Docker container that only the NAS itself can reach. You open an SSH tunnel from your computer, go to `http://localhost:4000`, and sign in with a password. Nothing gets a public address, and it costs nothing.

Drafts, pull requests and publishing still go through GitHub. The container stores nothing itself, so you can delete and rebuild it at any time.

**You need**

- a NAS with Docker, Docker Compose 2 and Git, and a 64-bit Intel, AMD or ARM processor
- SSH access to it, as in `ssh you@your-nas`

Depending on the NAS, put `sudo` in front of the `docker` commands.

## 1. Create the GitHub App

Follow [step 4 of SETUP.md](../SETUP.md#4-create-the-github-app), and nothing else in that file. You end up with an App ID, an installation ID and a `.pem` file. The file can stay as GitHub made it.

## 2. Get the code and the key onto the NAS

On the NAS:

```bash
git clone https://github.com/y0dev/portfolio.git
cd portfolio/dashboard/nas
cp settings.example settings.env
echo "DASHBOARD_UID=$(id -u)" > .env
echo "DASHBOARD_GID=$(id -g)" >> .env
```

The last two lines let the container read your key without making it readable for others.

On your computer, copy the key over. Replace both paths:

```bash
scp C:/path/to/key.pem you@your-nas:portfolio/dashboard/nas/github-key.pem
```

If `scp` fails on a Synology NAS, add `-O` after `scp`, or copy the file with File Station.

Back on the NAS, protect both files. Then delete the key from your computer.

```bash
chmod 600 github-key.pem settings.env
```

Git ignores the key and the settings, and they don't become part of the Docker image.

## 3. Choose a password and start it

All commands run in `portfolio/dashboard/nas`.

```bash
docker compose build
docker compose run --rm dashboard node dist-server/main.mjs set-password
```

The first build takes a few minutes. The second command asks for a password of at least 12 characters and prints a line. Put that line in `settings.env`, together with your App ID and installation ID. The file holds only a fingerprint of the password, not the password itself.

```bash
docker compose up -d
docker compose logs
```

**Check:** the log says `GitHub: connected`, with the number of articles and notes.

## 4. Open it

On your computer:

```bash
ssh -N -L 4000:127.0.0.1:4000 you@your-nas
```

Leave that window open; it shows nothing while it works. Go to **http://localhost:4000** and sign in. To shorten the command, add this to `~/.ssh/config` and run `ssh -N dashboard`:

```
Host dashboard
  HostName your-nas
  User you
  LocalForward 4000 127.0.0.1:4000
```

**Check that others are kept out:** on your computer, open `http://your-nas:4000`. It must not load.

Then publish a first entry with [step 7 of SETUP.md](../SETUP.md#7-publish-a-first-entry). Skip its last item, which is about Cloudflare.

## Away from home

Use a VPN to reach the NAS, such as Tailscale or the one built into your NAS or router, and open the same tunnel through it. Don't forward port 4000 in your router, and don't use Cloudflare Tunnel: both would put the dashboard on the internet with only its password in front.

## Without a tunnel, on your home network

You can also open the dashboard at the NAS's own address. **That connection isn't encrypted:** your password, your sign-in and your drafts could be read by a compromised device on your network. Use a password that you use nowhere else, and never forward the port in your router.

1. In `settings.env`, add the NAS's address: `DASHBOARD_HOSTS=localhost,127.0.0.1,192.168.1.10`
2. In `compose.yaml`, change the port line to `"4000:4000"`.
3. Run `docker compose up -d` and open `http://192.168.1.10:4000`.

## Keeping it running

- **Update:** `git pull`, then `docker compose up -d --build`. This also gets security fixes for the dashboard. Add `--pull always` to `docker compose build` now and then to update Node too.
- **Update without rebuilding:** the container can run the dashboard from a folder instead. See below.
- **Change the password:** repeat the `set-password` command, replace the line in `settings.env`, and run `docker compose up -d`. This also signs out every browser, for example after losing a laptop.
- **Signed out:** you stay signed in for 7 days, also when you rebuild or restart the container. If this happens while you're writing, sign in again in another tab and then save.
- **Stop it:** `docker compose down`.
- **If the NAS or the key may be compromised,** delete the key in the GitHub App's settings and create a new one. Someone with the key could change unprotected branches, and merge a pull request into `master` once its checks pass.

## Update without rebuilding

Your computer builds the dashboard and copies it to a folder on the NAS. The container runs from that folder and restarts itself within a few seconds when there is a new version. You stay signed in, and requests that are running are finished first.

Set it up once:

1. On your computer, with Node installed, run `npm ci` in the folder `dashboard`. Then fill a new folder on the NAS, next to `compose.yaml`:

   ```bash
   npm run nas:update -- M:/path/to/portfolio/dashboard/nas/app
   ```

2. In `compose.yaml`, add this under `volumes:`

   ```yaml
      - type: bind
        source: ./app
        target: /app
        read_only: true
        bind:
          create_host_path: false
   ```

3. Run `docker compose up -d`. The log names the version.

From then on, an update is `git pull` and the `npm run nas:update` command on your computer. Run `npm ci` again when the packages changed. Reload the page in your browser afterwards, because an open page keeps the old version.

To go back to an earlier version, check out that commit and run the same command. You only still need to rebuild, now and then, to update Node itself. Anyone who can write to the folder can change what the dashboard does, so share it as carefully as the key.

## When something doesn't work

| You see | What to do |
| --- | --- |
| `Missing settings` or `Can't use the GitHub key` in the log | Fix what it names, then run `docker compose up -d` |
| `GitHub: not working yet` with `401` | The key doesn't belong to this App, or the NAS's clock is wrong |
| `GitHub: not working yet` with `404` | The App ID or the installation ID is wrong |
| `administratively prohibited` from `ssh` | The NAS doesn't allow tunnels. Set `AllowTcpForwarding yes` in its `/etc/ssh/sshd_config` and restart SSH. Synology turns this off by default |
| `Address already in use` from `ssh` | Something else uses port 4000, such as `npm run dev`. Use `-L 4001:127.0.0.1:4000` and open port 4001 |
| `Unknown address` in the browser | Open it as `localhost`, or add the address to `DASHBOARD_HOSTS` as described above |
| The build stops for lack of memory | Build on your computer with `docker build -f dashboard/nas/Dockerfile -t portfolio-dashboard .` in the repository root, and move it with `docker save` and `docker load`. For an ARM NAS, add `--platform linux/arm64` |
