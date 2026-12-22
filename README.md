# Sori · Even G2 여행 자막과 화자 구분

[자막 속도 시험](https://heohobeom.github.io/g2-sori-travel/) · [기기 내 화자 구분 시험](https://heohobeom.github.io/g2-sori-travel/voice/) · [0.2.1 개발자 패키지](https://github.com/Heohobeom/g2-sori-travel/releases/tag/v0.2.1) · [사용성 점검 결과](qa/usability.md)

여행 중 중국어를 한국어로 보려면 **Even 앱의 기본 번역**을 먼저 사용하세요. [제조사 안내](https://www.evenrealities.com/ko-KR/blogs/buyers-guide/ai-glasses-price/)에 따르면 G2 소유자는 추가 구독료 없이 쓸 수 있습니다. [인터넷 연결](https://www.evenrealities.com/translation-glasses)이 필요하고 데이터 요금은 별도입니다. 링 없이 터치패드로 조작할 수 있습니다. [사용법과 대안](free-options.md)

| 패키지 | 할 수 있는 일 | 사용료 및 권한 |
|---|---|---|
| Sori Basic | 지난 번역 TXT 읽기, 예시로 읽는 속도 조절, 화자 표시가 있는 기록 필터링 | 추가 사용료 없음. 마이크·네트워크 권한 없음 |
| Sori Voice | 안경 음성 또는 WAV에서 두 화자의 발화 구간을 A·B로 표시하는 실험. 번역과 받아쓰기 미포함 | 추가 사용료 없음. 마이크 권한만 요청. 모델 별도 준비 |
| Sori Travel | G2 음성을 Soniox로 보내 실시간 한국어 번역과 화자 구분을 함께 처리 | [Soniox API 사용료](https://soniox.com/pricing). 마이크·네트워크 사용 |

세 가지는 독립 실행합니다. 기본 번역의 실시간 결과를 외부 앱에 전달하는 인터페이스는 확인한 Even Hub SDK 0.0.16에서 찾지 못했습니다. 두 앱이 동시에 마이크를 쓸 수 있는지도 확인하지 못했습니다. Sori의 표시 시간 설정은 Even 기본 번역에 적용되지 않습니다.

## 0.2.1에서 달라진 점

지난 자막을 읽는 중에는 자동으로 예시 화면으로 돌아가지 않습니다. 기록 재생 중 속도를 바꾸면 현재 문장의 남은 시간부터 조정합니다. Voice는 화면 아래에 마이크 중지 버튼을 고정하고 크기가 맞지 않는 모델을 선택하면 즉시 안내합니다.

## 무료 화자 구분 시험

1. 브라우저에서 [CAM++ 모델](https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_campplus_sv_zh-cn_16k-common.onnx)을 한 번 받습니다. 28.3MB이며 앱은 SHA-256으로 파일을 확인합니다.
2. Sori Voice에서 다운로드한 모델을 선택합니다. 웹에서는 16kHz·16비트 모노 PCM WAV 파일로 시험합니다. 안경 입력은 Even 앱 개발자 시험 환경에서 G2가 연결된 뒤 사용할 수 있도록 구현했습니다.
3. 참여자 모두 동의한 경우에만 분석을 시작합니다. 안경 마이크 입력은 한 번 탭하거나 휴대폰에서 중지를 누르면 끝납니다. 중지 시 진행 중인 구간은 버립니다. 앱은 서버로 음성이나 특징값을 보내지 않습니다. 웹을 열거나 모델을 받을 때는 인터넷이 필요합니다.
4. A와 B는 세션마다 새로 붙는 임시 표시입니다. 640ms 이상 조용해지거나 7초가 되면 구간을 처리합니다. 4초 이상이면 앞뒤 목소리도 비교합니다. 2초 미만이거나 애매하면 ?를 표시합니다. 녹음 환경과 잡음에 따라 같은 사람을 둘로 나누거나 다른 사람을 합칠 수 있습니다. 두 목소리가 겹쳤을 때 개별 음성을 복원하지 않습니다.

![시뮬레이터에서 확인한 마지막 두 발화](qa/voice/analysis.png)

[시뮬레이터의 파일 분석](qa/voice/README.md) · [무음 없는 91쌍과 겹말 시험](qa/voice-probes.md) · [PC용 Python 실험과 공개 자료 준비](local/README.md) · [안경 표시 검증](qa/README.md) · [자막 표시 시간](qa/pace.md)

## 기본 번역 기록과 표시 시간

[Even 앱의 번역 → 기록](https://support.evenrealities.com/hc/ko-kr/articles/14273831059983-%EB%B2%88%EC%97%AD)에서 TXT를 내보내고 Basic의 **번역 기록 열기**에서 열거나 붙여 넣으세요. 기본 설정은 한글이 있는 줄을 고릅니다. 한글이 없는 가격이나 주소는 모든 줄 포함으로 확인하세요. 실제 내보내기 서식과 앱 버전별 호환성은 미검증입니다.

화자 표시 사용을 켜면 줄 앞의 `화자 A:`, `[Speaker 1]` 같은 명시적인 표기를 읽습니다. 표기가 없으면 ?로 남깁니다. 목소리나 화자 정보가 없는 번역문에서 실제 화자를 복원할 수 없습니다. 재생 시각은 읽기 속도에 맞춰 생성합니다.

**속도 시험**을 누르면 가상 식당 대화가 시작됩니다. 아래에는 최신 문장을 즉시 띄우고 위에는 읽던 문장을 잠깐 더 남깁니다. 중간에 건너뛴 자막 수는 +숫자로 표시합니다. 보통 모드의 최소 읽기 목표는 1.5초이고 마지막 자막은 4.6초 후 사라집니다. 빠른 대화에서 모든 자막의 노출 시간을 보장할 수는 없습니다. 지난 자막은 최근 50개까지 다시 볼 수 있습니다.

![날짜와 가격 표시](qa/v02/numbers.png)

## 자막 조작

1. 웹에서는 **다른 예시**로 장면을 바꿉니다. 처음 화면은 가상의 식당 대화입니다. GitHub Pages에서는 키 입력이나 마이크 사용을 시작할 수 없습니다.
2. **안경다리 위아래 쓸기**로 지난 자막을 봅니다. 마지막까지 내려오면 최신 대화를 따라갑니다. 폰에서는 목록의 문장을 누르거나 최신을 누릅니다.
3. **한 번 탭**하면 지금 보는 화자만 표시합니다. 다시 탭하면 전체로 돌아갑니다. 휴대폰의 화자 버튼으로도 선택할 수 있습니다. 두 번 탭하면 Even 앱에 종료 메뉴를 요청합니다.
4. **핵심만**은 시간·금액·장소 등의 표현이 있는 최근 자막과 마지막 두 자막을 모읍니다. 번역이 확정된 문장을 그대로 발췌합니다. 대화를 새로 해석하거나 결론을 생성하지 않습니다.

<img src="phone.png" width="310" alt="휴대폰 예시 화면"> <img src="compact.png" width="255" alt="작은 화면과 다크 모드">

## 개발자 시험과 유료 실시간 번역

- EHPK는 Even Hub 개발자 테스트 파일입니다. Android APK나 스토어 등록 앱이 아닙니다. 세 패키지 모두 Even 앱 2.2.10 이상과 연결된 G2가 필요합니다. 실기기에서 설치와 동작을 확인하지 않았습니다. [Even Hub Private Testing](https://hub.evenrealities.com/docs/test/private-testing) 절차에 따라 본인 개발자 계정에서 설치 가능한 빌드로 준비하세요. 패키지 ID의 소유권이 요구되면 본인 ID로 해당 패키지의 JSON을 변경해 다시 빌드하세요.
이하 설명은 Soniox를 사용하는 Sori Travel 전용입니다.

- 폰에서 언어 선택을 눌러 자동 감지 또는 주로 듣는 언어를 설정합니다. 선택값은 인식 힌트입니다. 중국어는 zh를 사용하며 방언별 인식 품질은 확인하지 않았습니다.
- [Soniox 콘솔](https://console.soniox.com/)에서 프로젝트를 준비합니다. 개인 PC에서 Node.js 24로 이 저장소의 `node temporary-key.mjs`를 실행하면 원본 키를 화면에 표시하지 않고 입력할 수 있습니다. 환경변수 SONIOX_API_KEY도 지원합니다. 원본 키는 실시간 전사와 임시 키 발급 권한을 모두 가져야 합니다.
- [임시 키](https://docs.soniox.com/guides/authentication/temporary-api-keys)를 권장합니다. 동봉 도구가 발급한 임시 키는 5분 안에 한 번 연결할 수 있고 세션은 최대 10분입니다. 키를 공개 채팅이나 저장소에 올리지 마세요. 이 버전은 Soniox 기본 도메인을 사용합니다.
- G2 앱의 **유료 번역**에서 키를 입력하고, 대화에 참여하는 모두가 동의했을 때만 시작합니다. 비용과 데이터 사용량이 발생할 수 있습니다. 마치면 **번역 종료**를 누릅니다. 화면 이탈이나 잠금으로도 중단될 수 있습니다. 이전 세션에 자동으로 재연결하지 않습니다.

## 개인정보와 한계

- **한국어 제외와 화자 선택은 표시 필터입니다.** 한 채널로 수신하는 마이크 음성 전체가 한국어와 주변 소리를 포함해 Soniox로 전송됩니다. 가급적 조용한 환경에서 동의한 사람들과 사용하세요. [Soniox 실시간 API](https://docs.soniox.com/api-reference/stt/websocket-api)와 [인증 방식](https://docs.soniox.com/guides/authentication/websocket-authentication)을 사용합니다.
- 앱은 키·음성 파일·자막을 영구 저장하지 않습니다. 입력란은 시작 시 비우고 최근 50개 자막만 메모리에 둡니다. 종료 후 휴지통으로 지울 수 있습니다. 번역 서비스의 처리 정책은 별도입니다.
- 음성 수신이 3초 지연되면 알리고 12초 중단되면 종료합니다. 서버에서 응답이 없으면 연결 확인을 시도하고 15초 무응답 시 종료합니다. 클라이언트가 관찰한 수신 상태이며 번역 정확도 보장이 아닙니다.
- 실제 G2·Android에서 네트워크 허용 목록, 마이크, 화면 잠금과 재연결, 실제 중국어 화자 추정 품질과 지연은 미검증입니다. PlanOne이나 회사 시스템에 연결하지 않습니다.

## 개발과 검증

```sh
npm ci
npm test
npm run pack
npm run pack:basic
npm run pack:voice
npm run check
npm run check:usability
node qa/pace.mjs
```

브라우저 검증에는 Microsoft Edge를 사용합니다. Playwright에서 사용할 다른 설치 브라우저는 BROWSER_CHANNEL로 지정합니다. 모의 테스트는 실제 마이크와 Soniox 서비스에 접속하지 않습니다. 추가로 [공개 모델과 예제 WAV](local/README.md)를 준비하고 turns.py --demo를 실행한 뒤 저장소 루트에서 `npm run check:voice`와 `node voice/probes.mjs`를 실행합니다. Pages는 dist-basic을 docs로, dist-voice를 docs/voice로 복사합니다.

[Even Hub SDK](licenses/even_hub_sdk.txt) · [Lucide](licenses/lucide.txt) · [ONNX Runtime](voice/public/ONNX-LICENSE.txt) · [Third party notices](voice/public/ThirdPartyNotices.txt)
