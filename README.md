# AI 윤리 재판소 : 팩트체크 방탈출

중학교 1~3학년 청소년을 위한 디지털 윤리·리터러시 3D FPS 방탈출 교육 게임입니다. PC와 모바일 터치 조작을 모두 지원하며, AI 재판소 딜레마 판결과 드론 슈팅 및 관리자 서버 콘솔 기능을 제공합니다.

## GitHub Pages로 사이트 공유하기

1. 이 저장소를 GitHub에 업로드(`main` 또는 `master` 브랜치에 푸시)합니다.
2. GitHub 저장소의 **Settings → Pages**로 이동합니다.
3. **Build and deployment → Source**에서 **GitHub Actions**를 선택합니다.
4. `.github/workflows/deploy.yml` 워크플로우가 자동으로 실행되며, 완료 후 발급되는 `https://<username>.github.io/<repo>/` 주소를 학생들에게 공유할 수 있습니다.

> **참고 (GitHub Pages 정적 모드 vs 서버 모드)**
> - **GitHub Pages 정적 호스팅**: 별도 백엔드 없이 브라우저(`localStorage`) 기반으로 즉시 동작하며, 기본 제공 서버 3종(12개 스테이지)과 관리자 서버 편집을 바로 체험할 수 있습니다.
> - **Node.js 풀스택 서버 실행**: 여러 기기 간 실시간 서버 상태 동기화, 중앙 세션 관리, Gemini AI 기반 서술형 판결/시나리오 자동 생성을 사용하려면 아래 명령어로 서버를 실행하세요.

## 로컬 및 풀스택 서버 실행 방법

```bash
npm install
npm run build
npm start
```

개발 모드로 실행하려면:

```bash
npm run dev
```

환경 변수 설정 예시는 `.env.example`을 참고하세요(`GEMINI_API_KEY`, `ADMIN_PASSCODE`).
