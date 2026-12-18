import sys

import cv2

if __name__ == "__main__":
    index = int(sys.argv[1])
    cap = cv2.VideoCapture(index, cv2.CAP_DSHOW)
    if not cap.isOpened():
        sys.exit(f"camera {index} not found")
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    cap.set(cv2.CAP_PROP_SETTINGS, 1)
    print("Change settings in the dialog, press Q in the preview window to close.")
    while True:
        ok, frame = cap.read()
        if ok:
            cv2.imshow(f"camera {index}", frame)
        if cv2.waitKey(30) & 0xFF in (ord("q"), ord("Q")):
            break
    cap.release()
    cv2.destroyAllWindows()
