# XLSX to CSV Converter

A static React (Vite) app that converts Excel `.xlsx` files to CSV/TSV, JSON, SQL,
Markdown or HTML entirely in the browser. Files are never uploaded.

## Develop

```bash
npm ci
npm run dev       # http://localhost:5173
npm run lint
npm run build     # outputs static files to dist/
npm run preview   # serve dist/ locally
```

Conversion logic lives in `src/utils/convert.js` (pure functions, no React).
The Excel parser (`exceljs`) and `jszip` are loaded on demand, the first time
someone picks a file, so the initial page stays small.

## Google Analytics

- The measurement ID defaults to the one in `src/utils/Analytics.js`. To override it,
  set `VITE_GA_ID=G-XXXXXXX` at build time. Set `VITE_GA_ID=` (empty) to turn GA off.
- Consent Mode v2: GA loads with analytics cookies **denied**. They are granted
  only when the visitor clicks *Accept* in the cookie banner. Visitors can change
  their choice under *Cookie settings* in the footer.
- GA is not loaded at all when the browser sends Do Not Track or Global Privacy Control.
- Never send file names, cell data or raw error messages to GA.

Events:

| Event | Parameters |
|---|---|
| `page_view` | sent on every route change (SPA) |
| `conversion_start` | `mode`, `upload_method` (`file_picker`/`drag_drop`), `file_size` (bucket) |
| `conversion_complete` | `mode`, `file_size`, `sheet_count`, `row_count`, `duration_ms` |
| `conversion_error` | `error_type` (`invalid_type`/`too_large`/`parse_error`), `mode`, `file_size` |
| `export_download` | `export_format`, `delimiter`, `scope` (`sheet`/`all_sheets`/`all_sheets_zip`/`batch_zip`), `sheet_count`, `row_count`, `file_count` |
| `export_format_change` | `export_format` |
| `delimiter_change` | `delimiter` |
| `mode_change` | `mode` (`single`/`batch`) |
| `batch_files_added` | `file_count`, `upload_method` |
| `batch_complete` | `file_count`, `success_count`, `error_count`, `duration_ms` |

To see these parameters in GA4 reports, register them as custom dimensions or
metrics under *Admin → Custom definitions*.

## Deploy (Hetzner / any static host)

`npm run build` produces a fully static `dist/` folder. Copy it to the server, for example:

```bash
npm ci && npm run build
rsync -avz --delete dist/ user@your-server:/var/www/xlsx2csv/
```

nginx needs an SPA fallback, or direct visits to `/privacy-policy` return a 404.
Hashed assets can also be cached long-term:

```nginx
server {
    server_name xlsx2csv.com www.xlsx2csv.com;
    root /var/www/xlsx2csv;
    index index.html;

    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    location / {
        add_header Cache-Control "no-cache";
        try_files $uri $uri/ /index.html;
    }

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;
}
```
