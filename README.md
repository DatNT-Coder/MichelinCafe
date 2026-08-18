# CafeLink

Web quan ly quan cafe doi tac va hoa hong phong van. Frontend tinh duoc phuc vu boi Flask; API Python dung PostgreSQL.

## Chay du an

1. Tao database `cafelink` trong PostgreSQL va chay `db/init.sql`.
2. Sao chep `.env.example` thanh `.env`, sau do dien `DATABASE_URL` va `JWT_SECRET`.
3. Cai dependency Python:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

4. Chay:

```powershell
.\.venv\Scripts\python.exe app.py
```

Mo `http://localhost:4173`.

Tai khoan mau cung mat khau `CafeLink@2026`: `admin@cafelink.local`, `partner@cafelink.local`, `hr@cafelink.local`.

## API chinh

- `POST /api/auth/login`, `GET /api/auth/me`
- `GET|POST /api/cafes`
- `GET|POST /api/invoices`, `PATCH /api/invoices/:id/status`
- `GET /api/dashboard`
- `GET|POST /api/reconciliations`, `PATCH /api/reconciliations/:id/confirm`
- `GET /api/wallets/:cafeId`, `POST /api/wallets/:cafeId/top-up`
