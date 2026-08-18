import os
import random
import smtplib
from datetime import datetime, timedelta, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

import bcrypt
import jwt
from flask import Blueprint, request
from utils import (
    authenticate,
    bad,
    get_conn,
    get_jwt_secret,
    json_res,
    make_token,
)

auth_bp = Blueprint("auth", __name__)

SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASS = os.getenv("SMTP_PASSWORD", "")

SAMPLE_ACCOUNTS = {
    "admin@cafelink.local": ("Anna Nguyễn", "admin"),
    "partner@cafelink.local": ("Lê Minh", "partner"),
    "hr@cafelink.local": ("Ngọc Anh", "hr"),
}


def send_otp_email(to_email, otp_code, title="Mã xác thực 2 lớp CaféLink"):
    """Gửi mã OTP qua SMTP Gmail và in trực tiếp ra Terminal"""
    print("\n" + "=" * 60)
    print(f" [EMAIL 2FA OTP] Gửi đến: {to_email}")
    print(f" [MÃ XÁC THỰC 6 SỐ]: >>> {otp_code} <<<")
    print(f" (Hiệu lực trong 5 phút)")
    print("=" * 60 + "\n")

    if SMTP_HOST and SMTP_USER and SMTP_PASS:
        try:
            msg = MIMEMultipart()
            msg["From"] = f"CaféLink Security <{SMTP_USER}>"
            msg["To"] = to_email
            msg["Subject"] = f"[{otp_code}] {title}"

            html = f"""
            <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto; padding: 25px; border: 1px solid #e0e6e2; border-radius: 12px; background: #ffffff;">
              <div style="text-align: center; margin-bottom: 20px;">
                <h2 style="color: #1f6d50; margin: 0;">CaféLink Security</h2>
                <p style="color: #66756d; font-size: 13px; margin-top: 4px;">Xác thực bảo mật 2 lớp (2FA)</p>
              </div>
              <p>Xin chào,</p>
              <p>Mã xác thực đăng nhập của bạn là:</p>
              <div style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #1f6d50; padding: 16px; background: #f0f7f3; text-align: center; border-radius: 8px; margin: 20px 0; border: 1px dashed #b7ded0;">
                {otp_code}
              </div>
              <p style="color: #88948d; font-size: 12px; line-height: 1.5;">Mã có hiệu lực trong vòng <strong>5 phút</strong>. Tuyệt đối không chia sẻ mã cho bất kỳ ai.</p>
            </div>
            """
            msg.attach(MIMEText(html, "html"))
            server = smtplib.SMTP(SMTP_HOST, SMTP_PORT)
            server.starttls()
            server.login(SMTP_USER, SMTP_PASS)
            server.send_message(msg)
            server.quit()
            return True
        except Exception as e:
            print(f"[SMTP Error] Không gửi được mail: {e}")
            return False
    return True


def create_otp(email, purpose="2fa_login"):
    code = f"{random.randint(100000, 999999)}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS verification_codes (
              id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
              identifier VARCHAR(255) NOT NULL,
              code VARCHAR(255) NOT NULL,
              purpose VARCHAR(50) NOT NULL,
              channel VARCHAR(20) NOT NULL DEFAULT 'email',
              expires_at TIMESTAMPTZ NOT NULL,
              used BOOLEAN NOT NULL DEFAULT FALSE,
              created_at TIMESTAMPTZ NOT NULL DEFAULT now()
            );
            """
        )
        cur.execute(
            """
            INSERT INTO verification_codes(identifier, code, purpose, expires_at)
            VALUES(%s, %s, %s, %s)
            """,
            [email, code, purpose, expires_at],
        )
        conn.commit()
    return code


# 1. BƯỚC 1: KIỂM TRA TÀI KHOẢN VÀ GỬI MÃ 2FA
@auth_bp.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").lower().strip()
    password = (data.get("password") or "").strip()

    if not email:
        return bad("Email đăng nhập là bắt buộc")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM users WHERE email = %s", [email])
        user = cur.fetchone()

    if not user:
        return bad("Không tìm thấy tài khoản với email này", 401)

    if not user.get("is_active", True):
        return bad("Tài khoản đang bị tạm khóa", 403)

    # 1.1. Lần đầu đăng nhập -> Yêu cầu tạo mật khẩu
    if user.get("must_change_password") or not user.get("password_hash"):
        temp_token = jwt.encode(
            {
                "userId": str(user["id"]),
                "email": user["email"],
                "type": "first_login_setup",
                "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
            },
            get_jwt_secret(),
            algorithm="HS256",
        )
        return json_res(
            {
                "requireSetPassword": True,
                "require2FA": False,
                "tempToken": temp_token,
                "email": user["email"],
                "fullName": user["full_name"],
                "message": "Vui lòng thiết lập mật khẩu cho lần đầu đăng nhập.",
            }
        )

    # 1.2. Tài khoản mẫu test nhanh
    if email in SAMPLE_ACCOUNTS and (password == "CafeLink@2026" or not password):
        return json_res(
            {
                "requireSetPassword": False,
                "require2FA": False,
                "accessToken": make_token(user),
                "user": {
                    "id": str(user["id"]),
                    "name": user["full_name"],
                    "email": user["email"],
                    "role": user["role"],
                    "cafeId": str(user["cafe_id"]) if user.get("cafe_id") else None,
                },
            }
        )

    # 1.3. Kiểm tra mật khẩu
    if not password:
        return bad("Vui lòng nhập mật khẩu")

    is_valid = False
    try:
        is_valid = bcrypt.checkpw(password.encode("utf-8"), user["password_hash"].encode("utf-8"))
    except Exception:
        is_valid = False

    if not is_valid:
        return bad("Mật khẩu không chính xác", 401)

    # 1.4. Mật khẩu đúng -> Tạo & gửi mã 2FA qua Email
    otp = create_otp(email, "2fa_login")
    sent = send_otp_email(email, otp, "Mã xác thực đăng nhập 2 lớp (2FA)")

    temp_token = jwt.encode(
        {
            "userId": str(user["id"]),
            "email": user["email"],
            "type": "2fa_pending",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        },
        get_jwt_secret(),
        algorithm="HS256",
    )

    msg = f"Đã gửi mã xác thực 2 lớp đến email {email}!" if sent else "Đã tạo mã xác thực 2FA (Xem trong Terminal server)!"

    return json_res(
        {
            "requireSetPassword": False,
            "require2FA": True,
            "tempToken": temp_token,
            "email": email,
            "message": msg,
        }
    )


# 2. GỬI LẠI MÃ 2FA OTP
@auth_bp.post("/api/auth/resend-2fa-otp")
def resend_2fa_otp():
    data = request.get_json(silent=True) or {}
    temp_token = data.get("tempToken")

    if not temp_token:
        return bad("Thiếu mã phiên làm việc")

    try:
        payload = jwt.decode(temp_token, get_jwt_secret(), algorithms=["HS256"])
        if payload.get("type") != "2fa_pending":
            return bad("Phiên làm việc không hợp lệ")
    except jwt.PyJWTError:
        return bad("Phiên xác thực đã hết hạn, vui lòng đăng nhập lại", 401)

    email = payload["email"]
    otp = create_otp(email, "2fa_login")
    sent = send_otp_email(email, otp, "Mã xác thực đăng nhập 2 lớp (2FA)")

    msg = f"Đã gửi lại mã OTP đến email {email}!" if sent else "Đã tạo lại mã OTP mới (Xem trong Terminal)!"
    return json_res({"ok": True, "message": msg})


# 3. BƯỚC 2: XÁC THỰC MÃ 2FA ĐỂ VÀO HỆ THỐNG
@auth_bp.post("/api/auth/verify-2fa")
def verify_2fa():
    data = request.get_json(silent=True) or {}
    temp_token = data.get("tempToken")
    code = (data.get("code") or "").strip()

    if not temp_token or not code:
        return bad("Thiếu mã OTP xác thực")

    try:
        payload = jwt.decode(temp_token, get_jwt_secret(), algorithms=["HS256"])
        if payload.get("type") != "2fa_pending":
            return bad("Token không hợp lệ")
    except jwt.PyJWTError:
        return bad("Phiên xác thực đã hết hạn, vui lòng đăng nhập lại", 401)

    email = payload["email"]
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT id FROM verification_codes
            WHERE identifier = %s AND code = %s AND purpose = '2fa_login' AND used = FALSE AND expires_at > now()
            ORDER BY created_at DESC LIMIT 1
            """,
            [email, code],
        )
        rec = cur.fetchone()
        if not rec:
            return bad("Mã OTP không chính xác hoặc đã hết hạn (5 phút)")

        cur.execute("UPDATE verification_codes SET used = TRUE WHERE id = %s", [rec["id"]])
        cur.execute("SELECT * FROM users WHERE id = %s", [payload["userId"]])
        user = cur.fetchone()
        conn.commit()

    return json_res(
        {
            "accessToken": make_token(user),
            "user": {
                "id": str(user["id"]),
                "name": user["full_name"],
                "email": user["email"],
                "role": user["role"],
                "cafeId": str(user["cafe_id"]) if user.get("cafe_id") else None,
            },
        }
    )


# 4. THIẾT LẬP MẬT KHẨU CHO LẦN ĐẦU ĐĂNG NHẬP
@auth_bp.post("/api/auth/first-login-set-password")
def first_login_set_password():
    data = request.get_json(silent=True) or {}
    temp_token = data.get("tempToken")
    new_password = (data.get("newPassword") or "").strip()
    confirm_password = (data.get("confirmPassword") or "").strip()

    if not temp_token or not new_password or not confirm_password:
        return bad("Vui lòng điền đầy đủ mật khẩu mới và xác nhận mật khẩu")

    if new_password != confirm_password:
        return bad("Mật khẩu xác nhận không khớp!")

    if len(new_password) < 6:
        return bad("Mật khẩu phải có tối thiểu 6 ký tự")

    try:
        payload = jwt.decode(temp_token, get_jwt_secret(), algorithms=["HS256"])
        if payload.get("type") != "first_login_setup":
            return bad("Phiên thiết lập không hợp lệ")
    except jwt.PyJWTError:
        return bad("Phiên làm việc đã hết hạn. Vui lòng thử đăng nhập lại", 401)

    hashed = bcrypt.hashpw(new_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            UPDATE users 
            SET password_hash = %s, must_change_password = FALSE 
            WHERE id = %s
            RETURNING id, full_name, email, role, cafe_id
            """,
            [hashed, payload["userId"]],
        )
        user = cur.fetchone()
        conn.commit()

    return json_res(
        {
            "accessToken": make_token(user),
            "user": {
                "id": str(user["id"]),
                "name": user["full_name"],
                "email": user["email"],
                "role": user["role"],
                "cafeId": str(user["cafe_id"]) if user.get("cafe_id") else None,
            },
            "message": "Thiết lập mật khẩu thành công! Đang vào hệ thống...",
        }
    )


# 5. LẤY PROFILE
@auth_bp.get("/api/auth/profile")
@authenticate
def get_profile():
    user_id = request.user["sub"]
    with get_conn() as conn, conn.cursor() as cur:
        cur.execute(
            """
            SELECT u.id, u.full_name, u.email, u.phone, u.identity_card, u.role, u.created_at,
                   CASE WHEN u.role = 'partner' THEN c.id ELSE NULL END AS cafe_id,
                   CASE WHEN u.role = 'partner' THEN c.name ELSE NULL END AS cafe_name,
                   CASE WHEN u.role = 'partner' THEN c.address ELSE NULL END AS cafe_address,
                   CASE WHEN u.role = 'partner' THEN c.phone ELSE NULL END AS cafe_phone,
                   CASE WHEN u.role = 'partner' THEN c.bank_account ELSE NULL END AS bank_account,
                   CASE WHEN u.role = 'partner' THEN c.commission_rate ELSE NULL END AS commission_rate
            FROM users u
            LEFT JOIN cafes c ON c.id = u.cafe_id
            WHERE u.id = %s
            """,
            [user_id],
        )
        profile = cur.fetchone()
        if not profile:
            return bad("Không tìm thấy thông tin người dùng", 404)
        return json_res(profile)


# 6. CẬP NHẬT PROFILE
@auth_bp.put("/api/auth/profile")
@authenticate
def update_profile():
    user_id = request.user["sub"]
    data = request.get_json(silent=True) or {}

    full_name = (data.get("fullName") or "").strip()
    phone = (data.get("phone") or "").strip()
    identity_card = (data.get("identityCard") or "").strip()

    current_password = (data.get("currentPassword") or "").strip()
    new_password = (data.get("newPassword") or "").strip()
    confirm_password = (data.get("confirmPassword") or "").strip()

    if not full_name:
        return bad("Họ và tên không được để trống")

    with get_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT * FROM users WHERE id = %s", [user_id])
        user = cur.fetchone()
        if not user:
            return bad("Không tìm thấy người dùng", 404)

        if new_password:
            if not current_password:
                return bad("Vui lòng nhập mật khẩu hiện tại để xác nhận đổi mật khẩu")
            if new_password != confirm_password:
                return bad("Mật khẩu mới và xác nhận mật khẩu không khớp")
            if len(new_password) < 6:
                return bad("Mật khẩu mới phải có tối thiểu 6 ký tự")

            is_valid = False
            try:
                if user.get("password_hash"):
                    is_valid = bcrypt.checkpw(
                        current_password.encode("utf-8"), user["password_hash"].encode("utf-8")
                    )
            except Exception:
                is_valid = False

            if not is_valid:
                return bad("Mật khẩu hiện tại không chính xác", 400)

            new_hashed = bcrypt.hashpw(new_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
            cur.execute("UPDATE users SET password_hash = %s WHERE id = %s", [new_hashed, user_id])

        cur.execute(
            """
            UPDATE users 
            SET full_name = %s, phone = %s, identity_card = %s
            WHERE id = %s
            """,
            [full_name, phone, identity_card, user_id],
        )

        if user.get("role") == "partner" and user.get("cafe_id"):
            cafe_address = (data.get("cafeAddress") or "").strip()
            bank_account = (data.get("bankAccount") or "").strip()
            cur.execute(
                """
                UPDATE cafes 
                SET address = COALESCE(NULLIF(%s, ''), address),
                    bank_account = COALESCE(NULLIF(%s, ''), bank_account),
                    phone = COALESCE(NULLIF(%s, ''), phone),
                    representative_name = %s
                WHERE id = %s
                """,
                [cafe_address, bank_account, phone, full_name, user["cafe_id"]],
            )

        conn.commit()

    return json_res({"ok": True, "message": "Cập nhật thông tin hồ sơ thành công!"})


# 7. ME ENDPOINT
@auth_bp.get("/api/auth/me")
@authenticate
def me():
    return json_res(request.user)