from flask import Blueprint, request
from utils import bad, get_conn, json_res, authenticate, allow, audit
import os

wallet_bp = Blueprint("wallet", __name__)

# Hạn mức chuyển tiền nội bộ - có thể chỉnh qua biến môi trường trên Vercel
# mà không cần deploy lại code.
TRANSFER_MAX_PER_TX = float(os.getenv("TRANSFER_MAX_PER_TX", "5000000"))       # 5 triệu / lần
TRANSFER_DAILY_LIMIT = float(os.getenv("TRANSFER_DAILY_LIMIT", "20000000"))    # 20 triệu / ngày

# 1. API Nạp Coin vào ví cá nhân (Khi user bấm "Tôi đã chuyển khoản xong")
@wallet_bp.post("/api/wallets/<user_id>/top-up")
@authenticate
def top_up_personal_wallet(user_id):
    data = request.get_json(silent=True) or {}
    amount = float(data.get("amount") or data.get("coinAmount") or 0)

    if amount <= 0:
        return bad("Số tiền nạp phải lớn hơn 0")

    with get_conn() as conn, conn.cursor() as cur:
        # Tìm ví đúng theo user_id của cá nhân đang đăng nhập
        cur.execute("SELECT * FROM wallets WHERE user_id = %s FOR UPDATE", [user_id])
        w = cur.fetchone()
        
        # Nếu user này chưa có ví cá nhân, tiến hành tạo mới sạch sẽ cho user đó
        if not w:
            cur.execute(
                "INSERT INTO wallets(user_id, coin_balance, point_balance) VALUES(%s, 0, 0) RETURNING *",
                [user_id]
            )
            w = cur.fetchone()
            
        balance = float(w["coin_balance"]) + amount
        
        # Cập nhật số dư vào ví cá nhân
        cur.execute(
            "UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s",
            [balance, w["id"]],
        )
        
        # Lưu lịch sử giao dịch
        cur.execute(
            """
            INSERT INTO wallet_transactions(wallet_id, kind, coin_amount, balance_after, note)
            VALUES(%s, 'top_up', %s, %s, %s)
            """,
            [w["id"], amount, balance, data.get("note") or "Nạp Coin vào ví cá nhân qua QR"],
        )
        audit(cur, request.user["sub"], "top_up", "wallet", w["id"], {"amount": amount})
        conn.commit()
        
    return json_res({"coinBalance": balance})


# 2. Webhook SePay nhận tiền tự động (Hỗ trợ cả GET để test trình duyệt và POST từ SePay)
@wallet_bp.route("/api/webhook/bank-deposit", methods=["GET", "POST"])
def bank_webhook():
    if request.method == "GET":
        return json_res({"status": "active", "message": "Webhook endpoint is ready!"})

    # ---- 1. XÁC THỰC REQUEST THỰC SỰ ĐẾN TỪ SEPAY ----
    # Bắt buộc phải có, nếu không bất kỳ ai biết URL này đều tự cộng tiền được.
    # Cấu hình API Key trong SePay Dashboard (Cấu hình Webhook) và đặt cùng
    # giá trị vào biến môi trường SEPAY_WEBHOOK_APIKEY trên Vercel.
    expected_key = os.getenv("SEPAY_WEBHOOK_APIKEY", "")
    if expected_key:
        auth_header = request.headers.get("Authorization", "")
        # SePay gửi dạng: Authorization: Apikey <your_key>
        if auth_header != f"Apikey {expected_key}":
            print(f"[SePay Webhook] Từ chối request - Authorization không hợp lệ: {auth_header!r}")
            return json_res({"status": "error", "message": "Unauthorized"}, 401)

    data = request.get_json(silent=True) or {}

    # In toàn bộ payload thật ra Vercel Runtime Logs để đối chiếu field
    # nếu vẫn còn lỗi không nạp được tiền - đây là cách chắc chắn nhất để
    # biết SePay thực sự gửi field tên gì.
    print(f"[SePay Webhook] Payload nhận được: {data}")

    # ---- 2. ĐỌC ĐÚNG FIELD THẬT TỪ SEPAY (khác với field test cũ) ----
    # SePay gửi field "transferAmount" (số tiền) và "transferType" ('in'/'out'),
    # không phải "transaction_amount"/"amount" như code cũ - đây là nguyên nhân
    # chính khiến local test được nhưng lên production không cộng tiền.
    transfer_type = str(data.get("transferType") or data.get("transfer_type") or "in").lower()
    if transfer_type != "in":
        return json_res({"status": "ignored", "message": "Bỏ qua giao dịch tiền ra (transferType != in)"})

    content = str(
        data.get("content")
        or data.get("description")
        or ""
    ).upper()
    amount = float(
        data.get("transferAmount")
        or data.get("transaction_amount")
        or data.get("amount")
        or 0
    )

    if amount <= 0:
        print(f"[SePay Webhook] Bỏ qua - amount = 0. Payload: {data}")
        return json_res({"status": "error", "message": "Số tiền không hợp lệ hoặc field payload không khớp"})

    if "TOPUP" in content:
        try:
            parts = content.split("TOPUP")
            user_code = parts[1].strip().split()[0]

            with get_conn() as conn, conn.cursor() as cur:
                cur.execute("SELECT id FROM users WHERE id::text ILIKE %s", [f"{user_code}%"])
                user = cur.fetchone()

                if not user:
                    print(f"[SePay Webhook] Không tìm thấy user với mã: {user_code}")
                    return json_res({"status": "error", "message": f"Không tìm thấy user với mã: {user_code}"})

                user_id = user["id"]

                cur.execute("SELECT * FROM wallets WHERE user_id = %s FOR UPDATE", [user_id])
                w = cur.fetchone()
                if not w:
                    cur.execute(
                        "INSERT INTO wallets(user_id, coin_balance, point_balance) VALUES(%s, 0, 0) RETURNING *",
                        [user_id]
                    )
                    w = cur.fetchone()

                new_balance = float(w["coin_balance"] or 0) + amount

                cur.execute("UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s", [new_balance, w["id"]])

                cur.execute(
                    """
                    INSERT INTO wallet_transactions (wallet_id, kind, coin_amount, balance_after, note)
                    VALUES (%s, 'top_up', %s, %s, %s)
                    """,
                    [w["id"], amount, new_balance, f"Nạp tự động qua QR SePay: {amount}đ"]
                )
                conn.commit()
                print(f"[SePay Webhook] Thành công - user {user_id} +{amount}đ, số dư mới: {new_balance}đ")
                return json_res({"status": "success", "message": "Cộng tiền vào ví cá nhân thành công"})
        except Exception as e:
            print(f"[SePay Webhook] Lỗi xử lý: {e}")
            return json_res({"status": "error", "message": str(e)})

    return json_res({"status": "ignored", "message": "Không tìm thấy cú pháp TOPUP"})


# 3. API lấy thông tin ví của user đang đăng nhập
@wallet_bp.get("/api/wallets/me")
@authenticate
def get_my_wallet():
    user_id = request.user["sub"]
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM wallets WHERE user_id = %s", [user_id])
        w = cur.fetchone()
        if not w:
            # Nếu user chưa có ví, tự động tạo mới ví 0 đồng
            cur.execute(
                "INSERT INTO wallets(user_id, coin_balance, point_balance) VALUES(%s, 0, 0) RETURNING *",
                [user_id]
            )
            w = cur.fetchone()
            conn.commit()
        return json_res(w)


# 3b. Lấy lịch sử giao dịch của ví cá nhân - hỗ trợ tìm kiếm, lọc theo
#     loại giao dịch, khoảng ngày, và phân trang (limit/offset)
@wallet_bp.get("/api/wallets/me/transactions")
@authenticate
def get_my_wallet_transactions():
    user_id = request.user["sub"]
    limit = min(int(request.args.get("limit", 15)), 100)
    offset = max(int(request.args.get("offset", 0)), 0)
    kind = request.args.get("kind")
    date_from = request.args.get("from")
    date_to = request.args.get("to")
    q = (request.args.get("q") or "").strip()

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM wallets WHERE user_id = %s", [user_id])
        w = cur.fetchone()
        if not w:
            return json_res({"items": [], "total": 0})

        conditions = ["wt.wallet_id = %s"]
        params = [w["id"]]

        if kind and kind != "all":
            conditions.append("wt.kind = %s")
            params.append(kind)
        if date_from:
            conditions.append("wt.created_at::date >= %s")
            params.append(date_from)
        if date_to:
            conditions.append("wt.created_at::date <= %s")
            params.append(date_to)
        if q:
            conditions.append("(wt.note ILIKE %s OR cu.full_name ILIKE %s OR wt.id::text ILIKE %s)")
            like = f"%{q}%"
            params.extend([like, like, like])

        where_clause = " AND ".join(conditions)

        cur.execute(
            f"""
            SELECT COUNT(*) AS total
            FROM wallet_transactions wt
            LEFT JOIN users cu ON cu.id = wt.counterparty_user_id
            WHERE {where_clause}
            """,
            params,
        )
        total = cur.fetchone()["total"]

        cur.execute(
            f"""
            SELECT wt.id, wt.kind, wt.coin_amount, wt.balance_after, wt.note, wt.created_at,
                   cu.full_name AS counterparty_name
            FROM wallet_transactions wt
            LEFT JOIN users cu ON cu.id = wt.counterparty_user_id
            WHERE {where_clause}
            ORDER BY wt.created_at DESC
            LIMIT %s OFFSET %s
            """,
            params + [limit, offset],
        )
        items = cur.fetchall()

    return json_res({"items": items, "total": total})


# 3c. Dữ liệu biểu đồ dòng tiền vào/ra theo từng ngày (dùng generate_series
#     để đủ mốc ngày kể cả khi không có giao dịch, tránh biểu đồ bị đứt quãng)
@wallet_bp.get("/api/wallets/me/chart")
@authenticate
def get_my_wallet_chart():
    user_id = request.user["sub"]
    days = min(int(request.args.get("days", 30)), 90)

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT id FROM wallets WHERE user_id = %s", [user_id])
        w = cur.fetchone()
        if not w:
            return json_res([])

        cur.execute(
            """
            SELECT
              d::date AS date,
              COALESCE(SUM(CASE WHEN wt.coin_amount > 0 THEN wt.coin_amount ELSE 0 END), 0) AS total_in,
              COALESCE(SUM(CASE WHEN wt.coin_amount < 0 THEN ABS(wt.coin_amount) ELSE 0 END), 0) AS total_out
            FROM generate_series(CURRENT_DATE - (%s || ' days')::interval, CURRENT_DATE, '1 day') AS d
            LEFT JOIN wallet_transactions wt
              ON wt.wallet_id = %s AND wt.created_at::date = d::date
            GROUP BY d
            ORDER BY d
            """,
            [days - 1, w["id"]],
        )
        return json_res(cur.fetchall())


# ============================================================
# 4. CHUYỂN TIỀN NỘI BỘ GIỮA CÁC USER (HR <-> Quán đã được phân công)
# ============================================================

# 4a. Lấy danh bạ - danh sách người có thể chuyển tiền tới, dựa theo
#     quan hệ phân công trong bảng hr_assignments.
@wallet_bp.get("/api/wallets/contacts")
@authenticate
def get_transfer_contacts():
    role = request.user.get("role")
    my_id = request.user["sub"]

    with get_conn() as conn, conn.cursor() as cur:
        if role == "hr":
            # HR chuyển tiền cho các quán mình đang phụ trách
            cur.execute(
                """
                SELECT DISTINCT u.id, u.full_name, u.email, c.name AS cafe_name
                FROM hr_assignments ha
                JOIN cafes c ON c.id = ha.cafe_id
                JOIN users u ON u.cafe_id = c.id AND u.role = 'partner'
                WHERE ha.hr_user_id = %s
                  AND (ha.ends_on IS NULL OR ha.ends_on >= CURRENT_DATE)
                ORDER BY u.full_name
                """,
                [my_id],
            )
        elif role == "partner":
            # Chủ quán chuyển tiền cho các HR đang phụ trách quán mình
            cur.execute(
                """
                SELECT DISTINCT u.id, u.full_name, u.email, NULL AS cafe_name
                FROM hr_assignments ha
                JOIN users u ON u.id = ha.hr_user_id
                WHERE ha.cafe_id = %s
                  AND (ha.ends_on IS NULL OR ha.ends_on >= CURRENT_DATE)
                ORDER BY u.full_name
                """,
                [request.user.get("cafeId")],
            )
        elif role == "admin":
            # Admin có thể chuyển cho bất kỳ ai (vai trò giám sát toàn hệ thống)
            cur.execute(
                "SELECT id, full_name, email, NULL AS cafe_name FROM users WHERE id != %s AND is_active = TRUE ORDER BY full_name",
                [my_id],
            )
        else:
            return json_res([])

        return json_res(cur.fetchall())


# 4b. Thiết lập / đổi mã PIN giao dịch (6 chữ số, tách biệt mật khẩu đăng nhập)
@wallet_bp.post("/api/wallets/set-pin")
@authenticate
def set_transaction_pin():
    data = request.get_json(silent=True) or {}
    new_pin = str(data.get("newPin") or "").strip()
    current_pin = str(data.get("currentPin") or "").strip()

    if not new_pin.isdigit() or len(new_pin) != 6:
        return bad("Mã PIN phải gồm đúng 6 chữ số")

    my_id = request.user["sub"]
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT transaction_pin_hash FROM users WHERE id = %s", [my_id])
        row = cur.fetchone()

        # Nếu đã từng thiết lập PIN, bắt buộc nhập đúng PIN cũ mới cho đổi
        if row and row["transaction_pin_hash"]:
            cur.execute(
                "SELECT (transaction_pin_hash = crypt(%s, transaction_pin_hash)) AS ok FROM users WHERE id = %s",
                [current_pin, my_id],
            )
            check = cur.fetchone()
            if not check or not check["ok"]:
                return bad("Mã PIN hiện tại không đúng", 401)

        cur.execute(
            "UPDATE users SET transaction_pin_hash = crypt(%s, gen_salt('bf')) WHERE id = %s",
            [new_pin, my_id],
        )
        audit(cur, my_id, "set_transaction_pin", "user", my_id)
        conn.commit()

    return json_res({"message": "Đã thiết lập mã PIN giao dịch thành công"})


# 4c. Chuyển tiền nội bộ - ghi sổ kép, khóa hàng chờ chống race condition,
#     chống gửi trùng lặp (idempotency), kiểm tra hạn mức ngày.
@wallet_bp.post("/api/wallets/transfer")
@authenticate
def transfer_money():
    data = request.get_json(silent=True) or {}
    to_user_id = data.get("toUserId")
    amount = float(data.get("amount") or 0)
    pin = str(data.get("pin") or "").strip()
    note = (data.get("note") or "").strip()
    transfer_ref_id = data.get("transferRefId")  # UUID do client sinh - chống gửi trùng khi bấm 2 lần

    my_id = request.user["sub"]

    if not to_user_id:
        return bad("Vui lòng chọn người nhận")
    if str(to_user_id) == str(my_id):
        return bad("Không thể tự chuyển tiền cho chính mình")
    if amount <= 0:
        return bad("Số tiền chuyển phải lớn hơn 0")
    if amount > TRANSFER_MAX_PER_TX:
        return bad(f"Số tiền vượt quá hạn mức mỗi lần chuyển ({TRANSFER_MAX_PER_TX:,.0f}đ)")
    if not transfer_ref_id:
        return bad("Thiếu mã tham chiếu giao dịch (transferRefId)")

    with get_conn() as conn, conn.cursor() as cur:
        # ---- Chống gửi trùng lặp: nếu transferRefId này đã xử lý rồi thì trả kết quả cũ ----
        cur.execute("SELECT id FROM wallet_transactions WHERE transfer_ref_id = %s LIMIT 1", [transfer_ref_id])
        if cur.fetchone():
            return json_res({"message": "Giao dịch đã được xử lý trước đó", "duplicate": True})

        # ---- Xác thực mã PIN giao dịch ----
        cur.execute("SELECT transaction_pin_hash FROM users WHERE id = %s", [my_id])
        pin_row = cur.fetchone()
        if not pin_row or not pin_row["transaction_pin_hash"]:
            return bad("Bạn chưa thiết lập mã PIN giao dịch. Vui lòng thiết lập trước khi chuyển tiền.", 400)

        cur.execute(
            "SELECT (transaction_pin_hash = crypt(%s, transaction_pin_hash)) AS ok FROM users WHERE id = %s",
            [pin, my_id],
        )
        check = cur.fetchone()
        if not check or not check["ok"]:
            return bad("Mã PIN không đúng", 401)

        # ---- Xác nhận người nhận tồn tại ----
        cur.execute("SELECT id, role, cafe_id, full_name FROM users WHERE id = %s AND is_active = TRUE", [to_user_id])
        receiver = cur.fetchone()
        if not receiver:
            return bad("Người nhận không tồn tại hoặc đã ngừng hoạt động", 404)

        # ---- Xác nhận quan hệ hợp lệ (admin được miễn kiểm tra) ----
        my_role = request.user.get("role")
        if my_role != "admin":
            valid_relation = False
            if my_role == "hr" and receiver["role"] == "partner":
                cur.execute(
                    """
                    SELECT 1 FROM hr_assignments
                    WHERE hr_user_id = %s AND cafe_id = %s
                      AND (ends_on IS NULL OR ends_on >= CURRENT_DATE)
                    """,
                    [my_id, receiver["cafe_id"]],
                )
                valid_relation = cur.fetchone() is not None
            elif my_role == "partner" and receiver["role"] == "hr":
                cur.execute(
                    """
                    SELECT 1 FROM hr_assignments
                    WHERE hr_user_id = %s AND cafe_id = %s
                      AND (ends_on IS NULL OR ends_on >= CURRENT_DATE)
                    """,
                    [receiver["id"], request.user.get("cafeId")],
                )
                valid_relation = cur.fetchone() is not None

            if not valid_relation:
                return bad("Không được phép chuyển tiền cho người dùng này", 403)

        # ---- Lấy / tạo ví của cả 2 bên ----
        def get_or_create_wallet(user_id):
            cur.execute("SELECT * FROM wallets WHERE user_id = %s", [user_id])
            w = cur.fetchone()
            if not w:
                cur.execute(
                    "INSERT INTO wallets(user_id, coin_balance, point_balance) VALUES(%s, 0, 0) RETURNING *",
                    [user_id],
                )
                w = cur.fetchone()
            return w

        sender_wallet = get_or_create_wallet(my_id)
        receiver_wallet = get_or_create_wallet(to_user_id)

        # ---- Khóa cả 2 ví theo thứ tự ID cố định để tránh deadlock khi có
        #      giao dịch ngược chiều chạy đồng thời ----
        for wid in sorted([sender_wallet["id"], receiver_wallet["id"]]):
            cur.execute("SELECT id FROM wallets WHERE id = %s FOR UPDATE", [wid])

        # Đọc lại số dư mới nhất SAU KHI đã khóa (tránh dùng số liệu cũ)
        cur.execute("SELECT * FROM wallets WHERE id = %s", [sender_wallet["id"]])
        sender_wallet = cur.fetchone()
        cur.execute("SELECT * FROM wallets WHERE id = %s", [receiver_wallet["id"]])
        receiver_wallet = cur.fetchone()

        if float(sender_wallet["coin_balance"]) < amount:
            return bad("Số dư ví không đủ để thực hiện giao dịch")

        # ---- Kiểm tra hạn mức chuyển khoản trong ngày ----
        cur.execute(
            """
            SELECT COALESCE(SUM(ABS(coin_amount)), 0) AS total
            FROM wallet_transactions
            WHERE wallet_id = %s AND kind = 'transfer_out' AND created_at::date = CURRENT_DATE
            """,
            [sender_wallet["id"]],
        )
        spent_today = float(cur.fetchone()["total"])
        if spent_today + amount > TRANSFER_DAILY_LIMIT:
            remain = max(TRANSFER_DAILY_LIMIT - spent_today, 0)
            return bad(f"Vượt hạn mức chuyển khoản trong ngày. Còn lại có thể chuyển: {remain:,.0f}đ")

        # ---- Ghi sổ kép: trừ bên gửi, cộng bên nhận ----
        new_sender_balance = float(sender_wallet["coin_balance"]) - amount
        new_receiver_balance = float(receiver_wallet["coin_balance"]) + amount

        cur.execute("UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s",
                    [new_sender_balance, sender_wallet["id"]])
        cur.execute("UPDATE wallets SET coin_balance = %s, updated_at = now() WHERE id = %s",
                    [new_receiver_balance, receiver_wallet["id"]])

        cur.execute(
            """
            INSERT INTO wallet_transactions(wallet_id, kind, coin_amount, balance_after, note, transfer_ref_id, counterparty_user_id)
            VALUES(%s, 'transfer_out', %s, %s, %s, %s, %s)
            """,
            [sender_wallet["id"], -amount, new_sender_balance,
             note or f"Chuyển tiền cho {receiver['full_name']}", transfer_ref_id, to_user_id],
        )
        cur.execute(
            """
            INSERT INTO wallet_transactions(wallet_id, kind, coin_amount, balance_after, note, transfer_ref_id, counterparty_user_id)
            VALUES(%s, 'transfer_in', %s, %s, %s, %s, %s)
            """,
            [receiver_wallet["id"], amount, new_receiver_balance,
             note or f"Nhận tiền từ {request.user.get('name')}", transfer_ref_id, my_id],
        )

        audit(cur, my_id, "transfer_money", "wallet_transaction", None, {"to": to_user_id, "amount": amount})
        conn.commit()

    return json_res({"message": "Chuyển tiền thành công", "newBalance": new_sender_balance})