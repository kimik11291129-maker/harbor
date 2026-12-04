from flask import Flask

app = Flask(__name__)

@app.route("/")
def hello():
    return "반갑다! 나의 첫 docker 앱이다."

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)
    