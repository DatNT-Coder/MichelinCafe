import os
import traceback
from dotenv import load_dotenv

load_dotenv()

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
CORS(app, resources={r"/api/*": {"origins": "*"}}, supports_credentials=True)

# GẮN TRỰC TIẾP CORS HEADERS VÀO MỌI RESPONSE ĐỂ KHÔNG BAO GIỜ BỊ CHẶN
@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type,Authorization,X-Requested-With"
    response.headers["Access-Control-Allow-Methods"] = "GET,PUT,POST,DELETE,PATCH,OPTIONS"
    return response

@app.before_request
def handle_preflight():
    if request.method == "OPTIONS":
        res = Response()
        res.headers["Access-Control-Allow-Origin"] = "*"
        res.headers["Access-Control-Allow-Headers"] = "Content-Type,Authorization,X-Requested-With"
        res.headers["Access-Control-Allow-Methods"] = "GET,PUT,POST,DELETE,PATCH,OPTIONS"
        return res, 200

app.register_blueprint(auth_bp)
app.register_blueprint(cafes_bp)
app.register_blueprint(hrs_bp)
app.register_blueprint(invoices_bp)
app.register_blueprint(wallet_bp)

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