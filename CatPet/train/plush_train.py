import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import shutil
import tempfile


TRAIN_DIR = Path(__file__).resolve().parent
ROOT = (TRAIN_DIR.parent / (os.environ.get("CATPET_TRAIN_ROOT") or "train")).resolve()
POINT_NAMES = ("head", "rump", "sideA", "sideB")
IMAGE_SIZE = 640
OUTPUT_SHAPE = (1, 17, 8400)


def emit(kind, payload):
    print(f"CATPET_{kind} {json.dumps(payload, ensure_ascii=False)}", flush=True)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def read_sessions():
    for path in sorted((ROOT / "data").glob("*/meta.json")):
        if not re.fullmatch(r"\d{8}-\d{6}-\d{2}", path.parent.name):
            continue
        meta = read_json(path)
        if meta["frames"]:
            yield path.parent, meta


def pose_label(meta):
    width, height = meta["width"], meta["height"]
    points = [meta["points"][name] for name in POINT_NAMES]
    head, rump, side_a, side_b = points
    body_length = math.dist(head, rump)
    if not body_length:
        return None
    half_short = math.dist(side_a, side_b) / 2
    nx = (head[1] - rump[1]) / body_length * half_short
    ny = (rump[0] - head[0]) / body_length * half_short
    corners = [(x + sign * nx, y + sign * ny)
               for x, y in (head, rump) for sign in (-1, 1)]
    left = max(0, min(x for x, _ in corners))
    right = min(width, max(x for x, _ in corners))
    top = max(0, min(y for _, y in corners))
    bottom = min(height, max(y for _, y in corners))
    if right <= left or bottom <= top:
        return None
    fields = [0, (left + right) / (2 * width), (top + bottom) / (2 * height),
              (right - left) / width, (bottom - top) / height]
    for x, y in points:
        fields.extend((x / width, y / height, 2) if 0 <= x < width and 0 <= y < height else (0, 0, 0))
    return " ".join(map(str, fields)) + "\n"


def prepare_dataset(dataset):
    plush, empty = [], []
    for directory, meta in read_sessions():
        if meta["kind"] == "empty":
            empty.append((directory, meta, ""))
        elif (label := pose_label(meta)) is not None:
            plush.append((directory, meta, label))
        else:
            print(f"{directory.name}: 영상 안의 인형 상자 넓이가 0이라 건너뜁니다", flush=True)

    if len(plush) < 2:
        raise ValueError("인형 구간이 2개 이상 필요합니다")

    val_shared = len(plush) < 5
    valid = [session for i, session in enumerate(plush, 1) if i % 5 == 0]
    train = [session for i, session in enumerate(plush, 1) if i % 5 != 0]
    if val_shared:
        valid = train
    if dataset.resolve() != ROOT / "dataset":
        raise ValueError("학습 자료 폴더 경로를 확인해 주세요")
    if dataset.exists():
        shutil.rmtree(dataset)
    for split, sessions in (("train", train + empty), ("val", valid)):
        write_split(dataset, split, sessions)
    write_json(dataset / "validation.json", [
        {"id": directory.name, "frames": meta["frames"], "points": meta["points"]}
        for directory, meta, _ in valid
    ])
    config = dataset / "data.yaml"
    config.write_text(
        f"path: {json.dumps(dataset.as_posix(), ensure_ascii=False)}\n"
        "train: images/train\nval: images/val\n"
        "kpt_shape: [4, 3]\nflip_idx: [0, 1, 3, 2]\nnames: {0: plush}\n",
        encoding="utf-8",
    )
    return {
        "plushSessions": len(plush),
        "plushFrames": sum(len(meta["frames"]) for _, meta, _ in plush),
        "emptyFrames": sum(len(meta["frames"]) for _, meta, _ in empty),
        "valShared": val_shared,
    }


def write_split(dataset, split, sessions):
    images = dataset / "images" / split
    labels = dataset / "labels" / split
    images.mkdir(parents=True)
    labels.mkdir(parents=True)
    for directory, meta, label in sessions:
        for frame in meta["frames"]:
            if not re.fullmatch(r"\d{4}\.jpg", frame):
                raise ValueError(f"{directory.name}: 장면 이름이 올바르지 않습니다")
            stem = f"{directory.name}-{Path(frame).stem}"
            shutil.copyfile(directory / frame, images / f"{stem}.jpg")
            (labels / f"{stem}.txt").write_text(label, encoding="utf-8")


def letterbox(image):
    import cv2
    import numpy as np

    height, width = image.shape[:2]
    scale = IMAGE_SIZE / max(width, height)
    resized_width, resized_height = max(1, round(width * scale)), max(1, round(height * scale))
    left, top = (IMAGE_SIZE - resized_width) // 2, (IMAGE_SIZE - resized_height) // 2
    resized = cv2.resize(image, (resized_width, resized_height))
    canvas = np.full((IMAGE_SIZE, IMAGE_SIZE, 3), 114, dtype=np.uint8)
    canvas[top:top + resized_height, left:left + resized_width] = resized[:, :, ::-1]
    tensor = np.ascontiguousarray(canvas.transpose(2, 0, 1)[None], dtype=np.float32) / 255
    return tensor, scale, left, top


def check_model(model, dataset):
    import cv2
    import numpy as np
    import onnxruntime as ort

    session = ort.InferenceSession(str(model), providers=["CPUExecutionProvider"])
    found, total = 0, 0
    head_error, rump_error = 0.0, 0.0
    for record in read_json(dataset / "validation.json"):
        head, rump = (record["points"][name] for name in ("head", "rump"))
        body_length = math.dist(head, rump)
        for frame in record["frames"]:
            image = dataset / "images" / "val" / f"{record['id']}-{frame}"
            decoded = cv2.imdecode(np.frombuffer(image.read_bytes(), dtype=np.uint8), cv2.IMREAD_COLOR)
            tensor, scale, left, top = letterbox(decoded)
            output, = session.run(None, {"images": tensor})
            if output.shape != OUTPUT_SHAPE or not np.isfinite(output).all():
                raise ValueError("ONNX 출력 형식이 올바르지 않습니다")
            candidate = output[0, :, output[0, 4].argmax()]
            total += 1
            if candidate[4] < 0.5:
                continue
            found += 1
            head_error += math.dist(head, ((candidate[5] - left) / scale, (candidate[6] - top) / scale)) / body_length
            rump_error += math.dist(rump, ((candidate[8] - left) / scale, (candidate[9] - top) / scale)) / body_length
    return {"found": found, "total": total, "headError": head_error / found if found else None,
            "rumpError": rump_error / found if found else None}


def report_progress(trainer):
    emit("PROGRESS", {"epoch": trainer.epoch + 1, "epochs": trainer.epochs})


def publish_model(staged, destination):
    model = destination / "plush-pose.onnx"
    previous = staged / "previous.onnx"
    if model.exists():
        shutil.copyfile(model, previous)
    (staged / model.name).replace(model)
    try:
        (staged / "plush-pose.json").replace(destination / "plush-pose.json")
    except OSError:
        if previous.exists():
            previous.replace(model)
        else:
            model.unlink()
        raise


def train_model(epochs, dataset, model_dir):
    stats = prepare_dataset(dataset)
    os.environ["YOLO_AUTOINSTALL"] = "false"
    os.environ["YOLO_CONFIG_DIR"] = str(ROOT / "runs" / "ultralytics")
    os.environ.pop("ULTRALYTICS_API_KEY", None)
    import torch
    from ultralytics import YOLO, settings

    settings.update({"sync": False, "api_key": ""})
    weights = TRAIN_DIR / "weights"
    weights.mkdir(exist_ok=True)
    device = 0 if torch.cuda.is_available() else "cpu"
    print(f"학습 장치: {torch.cuda.get_device_name(device) if device == 0 else 'CPU'}", flush=True)
    model = YOLO(str(weights / "yolo11n-pose.pt"))
    model.add_callback("on_train_epoch_end", report_progress)
    model.train(data=str(dataset / "data.yaml"), project=str(ROOT / "runs"), name="pose",
                epochs=epochs, imgsz=IMAGE_SIZE, batch=16, degrees=180, workers=4,
                plots=False, patience=30, device=device)
    best = YOLO(str(model.trainer.best))
    exported = Path(best.export(format="onnx", imgsz=IMAGE_SIZE, simplify=True, opset=18, device="cpu"))
    model_dir.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=model_dir) as temporary:
        staged = Path(temporary)
        staged_model = staged / "plush-pose.onnx"
        shutil.copyfile(exported, staged_model)
        result = {
            "imgsz": IMAGE_SIZE, "keypoints": POINT_NAMES, "output": OUTPUT_SHAPE,
            "trainedAt": datetime.now(timezone.utc).isoformat(),
            **stats, "epochs": model.trainer.epoch + 1,
            "check": check_model(staged_model, dataset),
        }
        staged_summary = staged / "plush-pose.json"
        write_json(staged_summary, result)
        publish_model(staged, model_dir)
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=("train", "check"))
    parser.add_argument("--epochs", type=int, default=150)
    args = parser.parse_args()
    if not 1 <= args.epochs <= 300:
        parser.error("--epochs must be between 1 and 300")
    dataset, model_dir = ROOT / "dataset", ROOT / "model"
    try:
        if args.command == "train":
            result = train_model(args.epochs, dataset, model_dir)
        else:
            summary = model_dir / "plush-pose.json"
            result = read_json(summary)
            result["check"] = check_model(model_dir / "plush-pose.onnx", dataset)
            with tempfile.TemporaryDirectory(dir=model_dir) as temporary:
                staged = Path(temporary) / summary.name
                write_json(staged, result)
                staged.replace(summary)
    except Exception as error:
        emit("ERROR", {"message": str(error)})
        return 1
    emit("RESULT", result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
