import os
import sys
import traceback
from dotenv import load_dotenv

load_dotenv()

# Thêm thư mục chứa app.py (server/) vào sys.path để Python tìm được
# module 'routes' khi chạy trên Vercel (entry point chạy từ gốc project,
# không phải từ trong thư mục server/ như lúc chạy local).
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from flask import Flask, jsonify, send_from_directory, Response, render_template, request
from flask_cors import CORS
from werkzeug.exceptions import HTTPException

from routes.auth import auth_bp
from routes.cafes import cafes_bp
from routes.hrs import hrs_bp
from routes.invoices import invoices_bp
from routes.wallet import wallet_bp

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BASE_DIR)

TEMPLATE_DIR = os.path.join(ROOT_DIR, "client", "templates")
STATIC_DIR = os.path.join(ROOT_DIR, "client", "static")

PORT = int(os.getenv("PORT", "4173"))

app = Flask(__name__, template_folder=TEMPLATE_DIR, static_folder=STATIC_DIR, static_url_path="")

# Bật CORS cấu hình mở toàn diện cho toàn bộ các route /api/*
CORS(app, resources={r"/api/*": {"origins": "*"}}, supports_credentials=True)

# ĐĂNG KÝ BLUEPRINTS TRƯỚC
app.register_blueprint(auth_bp)
app.register_blueprint(cafes_bp)
app.register_blueprint(hrs_bp)
app.register_blueprint(invoices_bp)
app.register_blueprint(wallet_bp)

# BẮT MỌI REQUEST OPTIONS CHO TẤT CẢ CÁC ĐƯỜNG DẪN ĐỂ KHÔNG BAO GIỜ BỊ 404
@app.route('/api/<path:subpath>', methods=['OPTIONS'])
def handle_api_options(subpath):
    response = Response()
    response.headers.add("Access-Control-Allow-Origin", "*")
    response.headers.add("Access-Control-Allow-Headers", "Content-Type,Authorization")
    response.headers.add("Access-Control-Allow-Methods", "GET,PUT,POST,DELETE,PATCH,OPTIONS")
    return response, 200

@app.get("/")
def home():
    return render_template("index.html")

@app.get("/login")
def login_page():
    return render_template("login.html")

@app.get("/favicon.ico")
def favicon():
    return Response(status=204)

@app.get("/<path:path>")
def serve_static(path):
    if os.path.exists(os.path.join(STATIC_DIR, path)):
        return send_from_directory(STATIC_DIR, path)
    return jsonify({"error": "File không tồn tại"}), 404

@app.errorhandler(Exception)
def handle_exception(e):
    if isinstance(e, HTTPException):
        return jsonify({"error": e.description}), e.code
    traceback.print_exc()
    return jsonify({"error": f"Lỗi hệ thống: {str(e)}"}), 500

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=PORT, debug=True)