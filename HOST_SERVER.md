# CHODEUNG-US 온라인 멀티플레이 서버 안내

CHODEUNG-US 웹사이트는 GitHub Pages에서 계속 호스팅합니다. Render 서버는 웹사이트 파일을 제공하지 않으며, 플레이어 사이의 실시간 통신만 담당합니다.

## 1. 서버 배포

1. [Render](https://render.com/)에 접속합니다.
2. **New + → Blueprint**를 선택합니다.
3. GitHub 저장소 `woobinfire0222-maker/CHODEUNG-US`를 연결합니다.
4. 저장소의 `render.yaml`을 확인하고 **Apply**를 누릅니다.
5. 배포가 끝나면 Render 대시보드에서 서비스 주소를 확인합니다.

Render에서 표시된 주소가 `https://chodeung-us-server.onrender.com`이라면 온라인 플레이 서버 주소는 다음과 같습니다.

```
wss://chodeung-us-server.onrender.com
```

서비스 이름이 다르면 실제 Render 주소를 사용하세요. Render 주소의 웹페이지를 게임 사이트로 이용할 필요는 없습니다.

## 2. 게임 접속

1. 모든 플레이어가 [CHODEUNG-US 게임 사이트](https://woobinfire0222-maker.github.io/CHODEUNG-US/)에 접속합니다.
2. 메인 메뉴에서 **온라인 플레이**를 엽니다.
3. 플레이어 이름과 같은 Render WSS 주소를 입력합니다.
4. 방장이 **방 만들기**를 누르고 6자리 방 코드를 공유합니다.
5. 나머지 플레이어는 같은 서버 주소와 방 코드를 입력하고 **참가하기**를 누릅니다.
6. 최소 3명, 최대 15명까지 참가할 수 있습니다. 참가자들이 준비 완료를 누르면 방장이 게임을 시작합니다.

## 3. 서버가 전달하는 정보

- 플레이어의 게임 내 좌표와 이동 상태
- 게임 상태, 임무 진행, 회의 및 투표 상태
- 채팅과 게임 명령
- 방 참가, 퇴장, 준비 상태 및 설정

좌표는 CHODEUNG-US 맵 안에서 사용하는 게임 캐릭터의 위치입니다. 휴대전화나 컴퓨터의 GPS 위치를 수집하거나 공유하지 않습니다.

현재 구조에서는 방장 브라우저가 게임 진행을 계산하고 Render 서버가 상태를 다른 참가자에게 전달합니다. 따라서 방장은 게임이 끝날 때까지 브라우저와 게임 탭을 켜 두어야 합니다.

## 4. 무료 플랜 참고

- Render 무료 웹 서비스는 일정 시간 요청이 없으면 잠들 수 있어 첫 연결이 지연될 수 있습니다.
- 서비스가 재시작되면 접속 중인 방이 사라질 수 있습니다.
- 장시간 안정적으로 운영해야 한다면 Render의 현재 요금 및 제한을 확인하세요.

## 5. 로컬 테스트

Render 대신 같은 네트워크에서 테스트할 경우 Node.js를 설치하고 프로젝트의 `CHODEUNG-US-서버실행.bat`을 실행할 수 있습니다.

- 방장 PC: `ws://localhost:3000`
- 같은 네트워크 참가자: `ws://방장PC의IPv4주소:3000`

학교나 공용 Wi-Fi는 기기 간 통신을 차단할 수 있으므로 이 경우 Render WSS 서버를 사용하세요.

## 참고 링크

- 게임 사이트: https://woobinfire0222-maker.github.io/CHODEUNG-US/
- GitHub 저장소: https://github.com/woobinfire0222-maker/CHODEUNG-US
- Render: https://render.com/
- Node.js: https://nodejs.org/
