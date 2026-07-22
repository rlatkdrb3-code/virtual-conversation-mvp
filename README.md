# Virtual Conversation MVP

한국어 사용자가 영어·일본어 회화를 연습하는 실시간 음성 대화 MVP입니다. React 클라이언트가 WebRTC로 음성을 주고받고, 로컬 Express 서버가 OpenAI Realtime API 세션을 생성합니다.

> 이 프로젝트는 AI-assisted delivery로 완성했습니다. 코드 초안과 구현은 AI 도구가 수행했고, 저는 학습 시나리오·사용자 흐름·요구사항·검증 기준을 정의하고 연결 오류를 재현하며 최종 동작을 확인했습니다. 따라서 이 저장소는 순수 수기 코딩 역량보다 기술을 활용해 MVP를 구체화하고 검증한 경험을 보여 줍니다.

## 시작 동기와 현재 범위

영어 회화는 반복이 중요하지만 혼자 연습하면 흥미와 지속성을 유지하기 어렵다고 느꼈습니다. 좋아하는 애니메이션 캐릭터나 아바타처럼 친숙한 페르소나와 실제로 대화하는 경험을 더하면 회화 연습의 진입장벽을 낮추고 몰입을 높일 수 있다는 가설에서 오픈소스 프로젝트를 시작했습니다.

시간 제약으로 Realtime API·WebRTC 연결과 기본 회화 UI를 갖춘 기술 MVP까지만 진행했습니다. 캐릭터 선택 시스템, 학습 지속률·회화 성과에 대한 사용자 실험, 장기 운영은 수행하지 않았으므로 학습효과가 검증됐다고 주장하지 않습니다. 공개본에는 저작권이 확인되지 않은 애니메이션 캐릭터 자산을 포함하지 않으며, 향후 확장 시에도 직접 제작하거나 사용 권한이 확보된 아바타만 사용할 계획입니다.

## 핵심 기능

- WebRTC 기반 양방향 음성 대화
- Realtime API의 음성 응답과 입력 음성 전사
- 영어·일본어, 수준, 상황, 튜터 성격, 음성 선택
- 음성 자막과 텍스트 입력 보조
- 대화 흐름을 유지하면서 짧은 한국어 교정을 제공하는 프롬프트

## 구조

```text
Browser (React + WebRTC)
  ├─ microphone / remote audio
  ├─ transcript / text input
  └─ SDP offer
        ↓
Local Express server
  ├─ validates session options
  ├─ keeps the API key server-side
  └─ creates an OpenAI Realtime call
```

브라우저 번들에는 API 키가 들어가지 않습니다. 서버가 환경변수에서 키를 읽어 세션 생성 요청에만 사용합니다.

## 실행

요구사항: Node.js 20 이상, OpenAI API 키, 마이크를 사용할 수 있는 브라우저

```bash
npm install
printf 'OPENAI_API_KEY=your_key_here\n' > .env
npm run dev
```

- Web: <http://localhost:5173>
- API health check: <http://localhost:8787/api/health>

`.env` 파일은 Git에서 제외됩니다. 실제 키를 커밋하지 마세요.

## 검증

```bash
npm run check
npm run build
./scripts/security_check.sh
```

실제 음성 세션은 계정의 Realtime API 접근 권한과 브라우저 마이크 권한이 필요합니다. 이 저장소는 로컬 MVP이며, 공개 서비스로 운영하려면 인증·요청 제한·허용 출처 정책을 추가해야 합니다.

## 기술 스택

- React 19, TypeScript, Vite
- Express 5, Node.js
- WebRTC, RTCDataChannel
- OpenAI Realtime API

## 공개 범위

포함: UI, WebRTC 연결 흐름, 서버 측 세션 생성, 프롬프트 구성, 정적 검증 자동화.

제외: API 키, 환경설정 실값, 사용자 음성·대화 기록, 배포 자격증명. 이용 조건은 [NOTICE](NOTICE.md)를 확인해 주세요.
