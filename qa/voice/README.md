# Sori Voice 파일 분석 시험

2026-12-20 · Windows x64 · Even Hub Simulator 0.9.5 · WebView2

**결과** — 시험판 `dist-voice`를 그대로 복사해 실행했다. 안경에 모델 선택 안내가 표시됐고, 파일 분석 후 발화 5건과 마지막 두 구간을 확인했다.

[처음 화면](initial.png) · [분석 완료 화면](analysis.png)

| 순서 | 파일의 발화 구간 | 앱에 표시된 화자 |
|---|---|---|
| 1 | 0.2~2.2초 | A |
| 2 | 3.2~7.2초 | B |
| 3 | 8.0~8.7초 | ? |
| 4 | 9.6~14.5초 | A |
| 5 | 15.3~19.8초 | B |

이 시험은 [공개 예제 발화를 이어 만든 WAV](../../local/README.md)를 사용했다. 시뮬레이터의 앱 WebView에서 Playwright로 로컬 CAM++ 모델과 demo.wav를 선택하고 파일 분석을 눌렀다. 번들의 ONNX Runtime WebAssembly가 실행됐고 다섯 구간을 앱 기록에서 확인했다. 안경 캡처는 시뮬레이터의 `/api/screenshot/glasses` 응답을 576×288 원래 크기로 검정 배경에 합성했다.

모델·음성 파일은 이 폴더에 포함하지 않았다. 로컬 루프백으로만 시험했으며 마이크와 외부 서비스는 사용하지 않았다. 실기기 파일 선택, Android 메모리 사용량, 실제 거리에서의 화자 구분과 번역은 검증 범위에 포함하지 않았다.

| 파일 | SHA-256 |
|---|---|
| `index-Dca62ZED.js` | `0bd3122f9016eee78c11520eae635f3b63700d97a8601b269fbb414e754f90ba` |
| `3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx` | `e6af4d4c444f3dab01d991bb9b7d5af98eb979e329f6c8880a19d5553561ed25` |
| `demo.wav` | `2fd931866c1433f9fb66db2a5e6115a4d680d035491d3944f89ec4a8ba39fda3` |
