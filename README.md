# Paper Shore（纸岸）

A geography question bank for Chinese university entrance and mock exams. Browse by paper or question, search and filter the bank, open original papers and attachments, and view question images and available answers. The site runs on prebuilt data and assets; it requires no OCR, Node.js, or build step.

**Use Paper Shore online at [papershore.cn](https://papershore.cn/).**

## Local preview

The public repository includes the site code and question index. It does not include the paper scans, original attachments, or answer images. A fresh clone can display and search the index, but full previews and downloads require restoring `pages/`, `资料/`, `转印/`, and `data/answers/` from a complete asset copy.

On Windows, double-click `启动.cmd`. On any platform, open `index.html` in a modern browser. Alternatively, run `python -m http.server 8000 --bind 127.0.0.1` in the project directory and open <http://127.0.0.1:8000/>. This is a local preview only; the visitor count stays hidden.

| Path | Purpose |
| --- | --- |
| `index.html`、`assets/` | Page entry point, styles, and scripts |
| `data/bank.js`、`data/answers/` | Question bank and answer images |
| `pages/` | WebP paper pages used for question previews |
| `资料/`、`转印/` | Linked papers, answers, and attachments, including some Word documents |
| `server/visitors.py` | Optional visitor counter using the Python standard library and SQLite |
| `工具/`, root-level CSVs | Offline maintenance inputs and scripts; do not publish them |

Keep the original names and relative paths of `资料/`, `转印/`, `pages/`, and `data/answers/`. They are runtime assets, not disposable build caches. Rebuilding the question bank requires the original grouping and OCR workspace; do not run `工具/` scripts or the historical deployment script to publish the prepared site.

## Server deployment

These instructions target Debian or Ubuntu with Nginx and systemd. Replace `papers.example.com` and `deploy` with your hostname and SSH account. Point DNS at the server, allow TCP ports 80 and 443 in the cloud security group and host firewall, and keep your existing SSH rules. On a mainland China cloud host, complete ICP filing as required by your provider. On a shared server, inspect the existing Nginx virtual hosts and TLS setup first; change only the Paper Shore site.

### 1. Upload and stage the site

From the local project directory, run the following in a POSIX shell such as Git Bash on Windows. Only the listed static files belong in the public web root. Confirm you have permission to publish the papers and attachments. The archive is about 4.8 GiB; allow space for the upload, the extracted site, and retained releases.

```sh
tar -cf ../paper-shore.tar -- index.html assets data pages 资料 转印
scp ../paper-shore.tar deploy@papers.example.com:~/paper-shore.tar
scp server/visitors.py deploy@papers.example.com:~/paper-shore-visitors.py  # Only if enabling the visitor counter
```

Connect over SSH and run the following. Each deployment gets a fresh directory; previous releases are not overwritten.

```sh
sudo apt update
sudo apt install nginx python3  # Python 3.9 or later for the verification snippet
sudo install -d -m 0755 /srv/paper-shore-releases
release=$(sudo mktemp -d /srv/paper-shore-releases/release.XXXXXXXX)
sudo tar -xf "$HOME/paper-shore.tar" -C "$release" --no-same-owner --no-same-permissions
sudo chmod 0755 "$release"
sudo chmod -R a+rX "$release"
```

On the server, verify all local asset references before switching the active release:

```sh
sudo python3 - "$release" <<'PY'
import json
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

root = Path(sys.argv[1]).resolve()
raw = (root / 'data/bank.js').read_text(encoding='utf-8-sig').strip()
if not raw.startswith('window.BANK=') or not raw.endswith(';'):
    raise SystemExit('Unexpected bank.js format')
bank = json.loads(raw[len('window.BANK='):-1])
paths = {'index.html', 'assets/app.css', 'assets/app.js',
         'assets/visits.js', 'assets/paper-shore.svg', 'data/bank.js'}
for paper in bank['papers']:
    for attachment in paper['files']:
        url = urlsplit(attachment['url'])
        if url.scheme or url.netloc:
            continue
        paths.add(unquote(url.path))
    for question in paper['questions']:
        for clip in question.get('clips', []):
            paths.add(f"pages/{paper['id']}/{clip[0]}.webp")
        if question.get('solutionImage'):
            paths.add(question['solutionImage'])
for rel in sorted(paths):
    target = (root / rel).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise SystemExit(f'Missing or invalid site file: {rel}')
PY
```

After verification passes, record the previous release path if one exists. Only proceed if `/srv/paper-shore-current` is absent or points to a release for this site:

```sh
if [ -L /srv/paper-shore-current ]; then readlink /srv/paper-shore-current; fi
sudo ln -s -- "$release" /srv/paper-shore-current.new &&
  sudo mv -Tf -- /srv/paper-shore-current.new /srv/paper-shore-current
```

### 2. Configure Nginx and HTTPS

For a new site, save this as `/etc/nginx/conf.d/paper-shore.conf`. If Paper Shore already has a virtual host, update the existing `root` and `location` directives rather than creating a second host for the same name. If TLS is already configured, preserve it and skip certificate issuance.

```nginx
server {
    listen 80;
    server_name papers.example.com;
    root /srv/paper-shore-current;
    index index.html;
    charset utf-8;
    autoindex off;
    gzip on;
    gzip_types text/css application/javascript text/javascript image/svg+xml;
    add_header X-Content-Type-Options nosniff always;

    location ~ (^|/)\. { return 404; }
    location / { try_files $uri $uri/ =404; }
}
```

```sh
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d papers.example.com
sudo certbot renew --dry-run
curl -fsSI https://papers.example.com/
curl -fsSI --compressed https://papers.example.com/data/bank.js
```

In a browser, open a paper and try its original-paper and attachment links. Switch to the question view (`逐题`) and check a question preview and an answer image. Remove the uploaded archive only after the new release is working, and retain at least one previous release. To roll back, use the same `ln -s` and `mv -Tf` commands with `release` set to the previous path.

### 3. Optional: enable the visitor counter

The static site works without the counter and keeps its footer hidden. The counter requires HTTPS: the browser sends a same-origin `POST /api/visitors` request, and the service deduplicates visits using a random identifier in a secure cookie. The total counts browser identifiers, not people.

```sh
sudo install -D -m 0644 "$HOME/paper-shore-visitors.py" /opt/paper-shore/visitors.py
```

Create `/etc/systemd/system/paper-shore-visitors.service`:

```ini
[Unit]
Description=Paper Shore visitor counter
After=network.target

[Service]
DynamicUser=yes
StateDirectory=paper-shore
StateDirectoryMode=0700
ExecStart=/usr/bin/python3 /opt/paper-shore/visitors.py /var/lib/paper-shore/visitors.sqlite3 8766
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Add this location to the Paper Shore **HTTPS** `server` block. Preserve the original `Host` header because the counter uses it to check the request origin. Do not expose port 8766 publicly; the Python service listens on loopback only.

```nginx
location = /api/visitors {
    access_log off;
    proxy_pass http://127.0.0.1:8766;
    proxy_set_header Host $http_host;
}
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now paper-shore-visitors
sudo nginx -t && sudo systemctl reload nginx
curl -fsS -X POST -H 'Origin: https://papers.example.com' https://papers.example.com/api/visitors
```

The curl request adds one test identifier. Open the site in a browser to check that the footer appears and that refreshing in the same browser does not increase the count. For troubleshooting, run `sudo journalctl -u paper-shore-visitors -n 50`. The database stays outside the web root and survives site updates and rollbacks. Back it up separately before migrating the service.
