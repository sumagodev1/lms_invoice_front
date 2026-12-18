# SARTHI Invoicing panel

The screens of the invoicing module: dashboards, batches, batch-wise invoicing, purchase orders, invoices, payments, reports and
configuration (PRD v3.0 §22). React 18, Vite and plain CSS. It needs the API,
[lms_invoice_backend](https://github.com/sumagodev1/lms_invoice_backend) (called `invoice_api` below); it stores nothing itself except the sign-in of this browser.

## Try it with made-up data

Node.js 20.19+ or 22.12+. No database server, no `.env`:

```
cd invoice_api
npm ci
npm run demo      # the API with invented batches, invoices and payments, on port 5201
```

and in a second terminal:

```
cd invoice_front
npm ci
npm run dev       # the panel on http://localhost:5276
```

The demo lists its sign-ins when it starts, one per role. Its data is in memory and gone when it stops.

## Work on it

```
npm run dev          # /api goes to http://localhost:5201 (VITE_API_PROXY_TARGET changes that)
npm test             # in jsdom, against a stand-in server; no API needed
npm run typecheck
npm run build        # dist/
```

| Where | What |
|---|---|
| `src/App.tsx` | Every address, with the permissions that open it |
| `src/session.tsx` | The signed-in user, `useCan`, the first page of each role |
| `src/api.ts`, `src/hooks.ts` | Calls, errors per field, loading, filters kept in the address, one change at a time |
| `src/format.ts` | ₹ with Indian grouping, DD/MM/YYYY, Indian time, names of codes |
| `src/components/` | Tables, forms, dialogs, charts, history, files |
| `src/pages/` | One file per area, loaded when it is first opened |
| `src/styles.css` | All styling; the colours are the variables at the top |

Rules that keep it correct:

- Amounts are decimal text from the server and are never turned into numbers for arithmetic. The outstanding amount while a payment
  is typed is worked out in whole paise; everything stored or printed is calculated by the API.
- The panel hides what a role may not do. The API decides, on every call.
- Milestones, percentages and labels come from the configuration: the grid has as many milestone columns as the batches need.

## Deploy

`npm ci && npm run build`, then serve `dist/` over HTTPS with the API behind the same address under `/api`. Two things the web server
must do:

- answer unknown paths with `index.html` (the panel has its own addresses, such as `/invoices/…`);
- if it sends a Content-Security-Policy, allow `blob:` for `frame-src` and `img-src` (PDF previews and logos are opened as blobs).

With the API on another address, build with `VITE_API_BASE_URL=https://…/api/v1` and add the panel's address to the API's
`CORS_ORIGINS`.
