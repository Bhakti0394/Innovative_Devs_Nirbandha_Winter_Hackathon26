# MiniFASNet passive presentation-attack detection

ONNX exports of the official weights from https://github.com/minivision-ai/Silent-Face-Anti-Spoofing (Apache 2.0, LICENSE.txt), converted with torch.onnx (opset 17). Outputs matched PyTorch to within 2e-6.

Contract (same as upstream): BGR, 80x80, pixel values 0-255 (not divided by 255), crops of 2.7x and 4.0x the face box, softmax over 3 classes, average the two models, class 1 = real.

Not certified and not yet evaluated on this project's webcam. Sign-in stays in log-only mode until `VITE_FACE_PAD_ENFORCE=true` is set.
