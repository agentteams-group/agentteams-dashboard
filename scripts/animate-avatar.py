"""Read a normalized avatar from stdin and emit a looping WebP when supported."""

import os
from pathlib import Path
import sys

import cv2
import numpy as np


CATALOG = Path(__file__).resolve().parent.parent / "public" / "avatars"
# These illustrations are stylized enough to use their known eye positions.
ANIMALS = {
    1: ((0.366, 0.58), (0.674, 0.58)),
    2: ((0.366, 0.54), (0.674, 0.54)),
    3: ((0.357, 0.55), (0.682, 0.55)),
}


def detect(gray, cascade, min_size, neighbors):
    classifier = cv2.CascadeClassifier(str(cascade))
    if classifier.empty():
        return ()
    return classifier.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=neighbors,
                                       minSize=(min_size, min_size))


def estimated_eyes(image, face, vertical=0.45):
    x, y, width, height = face
    eyes = []
    radius = max(3, round(width * 0.13))
    for position in (0.27, 0.73):
        center_x, center_y = round(x + width * position), round(y + height * vertical)
        left, right = max(0, center_x - radius), min(image.shape[1], center_x + radius + 1)
        top, bottom = max(0, center_y - radius), min(image.shape[0], center_y + radius + 1)
        patch = image[top:bottom, left:right, :3].astype(np.float32)
        yy, xx = np.mgrid[top:bottom, left:right]
        proximity = np.maximum(0, 1 - np.hypot(xx - center_x, yy - center_y) / radius)
        contrast = np.maximum(0, 155 - patch.mean(axis=2))
        vivid = np.maximum(0, patch[:, :, 0] - patch[:, :, 2] - 32)
        weights = proximity**2 * (contrast + 2 * vivid)**2
        total = weights.sum()
        eyes.append((float((xx * weights).sum() / total), float((yy * weights).sum() / total))
                    if total else (center_x, center_y))
    return eyes, width * 0.20, height * 0.21


def animal_preset(image):
    height, width = image.shape[:2]
    thumbnail = cv2.resize(image[:, :, :3], (32, 32), interpolation=cv2.INTER_AREA)
    for index, positions in ANIMALS.items():
        original = cv2.imread(str(CATALOG / f"animal-{index}.png"))
        if original is None:
            continue
        reference = cv2.resize(original, (32, 32), interpolation=cv2.INTER_AREA)
        if cv2.absdiff(reference, thumbnail).mean() <= 2:
            return [(x * width, y * height) for x, y in positions], width * 0.13, height * 0.17
    return None


def pixel_robot(gray):
    height, width = gray.shape
    bright = gray >= 140
    if (gray < 88).mean() < 0.83 or not 0.009 <= bright.mean() <= 0.14:
        return None
    band = bright[round(.22 * height):round(.61 * height)]
    if band[:, round(.46 * width):round(.54 * width)].mean() > 0.16:
        return None
    eyes = []
    for start, end in ((.15, .46), (.54, .85)):
        left, right = round(start * width), round(end * width)
        y, x = np.where(band[:, left:right])
        if not len(x) or len(x) > width * height * 0.05:
            return None
        eyes.append((float(x.mean() + left), float(y.mean() + round(.22 * height))))
    if abs(eyes[0][1] - eyes[1][1]) > height * 0.08:
        return None
    return eyes, width * 0.15, height * 0.16


def face_to_animate(image):
    gray = cv2.cvtColor(image[:, :, :3], cv2.COLOR_BGR2GRAY)
    preset = animal_preset(image)
    if preset:
        return preset

    equalized = cv2.equalizeHist(gray)
    haar = Path(cv2.data.haarcascades)
    people = detect(equalized, haar / "haarcascade_frontalface_default.xml", 40, 6)
    if len(people) == 1:
        x, y, width, height = people[0]
        eyes = detect(equalized[y:y + height * 3 // 5, x:x + width],
                      haar / "haarcascade_eye_tree_eyeglasses.xml", 12, 5)
        if len(eyes) == 2:
            centers = [(x + left + w / 2, y + top + h / 2) for left, top, w, h in eyes]
            if abs(centers[0][0] - centers[1][0]) >= width * 0.24:
                return centers, width * 0.18, height * 0.17
    elif len(people) > 1:
        return None

    anime_cascade = os.environ.get("AGENTTEAMS_AVATAR_MOTION_ANIME_CASCADE")
    if anime_cascade:
        anime = detect(equalized, anime_cascade, 32, 5)
        if len(anime) == 1:
            return estimated_eyes(image, anime[0])
        if len(anime) > 1:
            return None

    cats = detect(equalized, haar / "haarcascade_frontalcatface_extended.xml", 44, 6)
    if len(cats) == 1:
        return estimated_eyes(image, cats[0], vertical=0.42)
    if len(cats) > 1:
        return None
    return pixel_robot(gray)


def blink(image, feature, amount):
    eyes, radius_x, radius_y = feature
    yy, xx = np.indices(image.shape[:2], dtype=np.float32)
    source_y = yy.copy()
    eye_height = radius_y * 0.48
    for x, y in eyes:
        delta_y = yy - y
        distance = np.abs(delta_y)
        weight = np.clip((radius_x - np.abs(xx - x)) / (radius_x * 0.48), 0, 1)
        compressed = eye_height * (1 - 0.91 * amount * weight)
        stretched = np.where(distance < compressed, distance / compressed * eye_height,
                             eye_height + (distance - compressed) * (radius_y - eye_height)
                             / (radius_y - compressed))
        source_y += np.where(distance < radius_y, np.sign(delta_y) * stretched - delta_y, 0)
    return cv2.remap(image, xx, source_y, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def main():
    cv2.setNumThreads(1)
    image = cv2.imdecode(np.frombuffer(sys.stdin.buffer.read(), dtype=np.uint8), cv2.IMREAD_UNCHANGED)
    if image is None:
        return
    if len(image.shape) == 2:
        image = cv2.cvtColor(image, cv2.COLOR_GRAY2BGR)
    feature = face_to_animate(image)
    if feature is None:
        return
    animation = cv2.Animation()
    animation.loop_count = 0
    animation.frames = [image, blink(image, feature, .55), blink(image, feature, 1), blink(image, feature, .35)]
    animation.durations = [2400, 65, 85, 70]
    success, encoded = cv2.imencodeanimation(".webp", animation, [cv2.IMWRITE_WEBP_QUALITY, 82])
    if success:
        sys.stdout.buffer.write(encoded.tobytes())


if __name__ == "__main__":
    main()
