# IDOL 3D (Orbit-frontend)

사진 한 장을 올리면 손으로 돌려 볼 수 있는 3D가 되는 웹 서비스다. 휴대폰과 컴퓨터에서 같은 페이지가 폭에 따라 모양을 바꾸고,
밝은 화면과 어두운 화면이 있다. 3D를 만드는 모델과 실험 기록은 [packetways/Orbit](https://github.com/packetways/Orbit)에,
서버는 packetways/Orbit-backend에 있다. 이 저장소는 Orbit의 `frontend/` 폴더를 커밋 기록째 떼어 온 것이다(12/15).

**서비스 주소: https://orbit.radish-mu.cloud**

아래 A~H는 관통 프로젝트 산출물 순서다. 숫자는 모두 실험·시험 보고서에서 가져왔다. 개발자용 설명은 그 뒤
[들어 있는 것](#들어-있는-것)부터다.

## A. 팀원과 맡은 일

| 팀원 | 맡은 일 |
|---|---|
| 김윤석 | 3D 생성 모델(Idol) 경량화: 스텝 증류, int8 양자화, 카메라 다시 맞추기 실험. 웹 화면 전체(이 저장소): 올리기·기다리기·결과·닮은 물체·커뮤니티·작동 원리. |
| 무결 | Django 백엔드 서버(Orbit-backend): API, GPU 작업자 1개와 대기열, 결과 파일 보관(1시간)과 브라우저별 접근 제한. 배포와 운영. 동영상 → 3D 가우시안(3DGS) 담당(서비스에는 아직 없음). |

## B. 목표와 실제 구현 정도

| 목표 | 지금 | 비고 |
|---|---|---|
| 사진 한 장 → 3D | 됨 | 한 장에 6.4~6.6초(10명 동시 시험, 12/21). GLB·STL로 내려받기 |
| 동영상 → 3D | 화면 됨, 서버 아직 | 서버가 동영상을 받기 시작하면 화면의 동영상 버튼이 저절로 열린다. 지금 서버는 동영상 요청에 501로 답해서 화면에는 "동영상은 곧 됩니다."로 보인다. 마감 안에 사진 쪽 품질과 안정성을 먼저 끝내기로 범위를 줄였다 |
| 여러 명이 동시에 쓰기 | 됨, 한 가지 남음 | 10장 동시 × 10번: 2~10차 90건 모두 완료. 1차에서 9건의 작업 기록이 사라졌고 원인은 아직 모른다 |
| 기다리는 동안 상황 보여 주기 | 됨 | 대기 순번과 예상 시간(순번 × 약 7초), 단계 표시 |
| 닮은 물체 추천 | 됨, 목록 늘리는 중 | 서버의 추천 목록은 아직 데모 6개라 같은 종류가 있을 때만 잘 맞는다(딸기 0.93, 안락의자 0.46). 실제 물체 830개(Google Scanned Objects, CC BY 4.0)의 사진·출처·fixture·벡터는 Orbit `catalog/`에 있다. 서버에 복사하면 목록에 들어간다(Orbit `docs/catalog.md`) |
| 커뮤니티 | 화면 됨, 서버 API 없음 | 글·댓글·추천·인기글 화면 완성. 서버에 커뮤니티 API가 생기기 전에는 예시 글로 보인다([약속서](app/community-api.md)) |
| 페이지 5개 이상 | 7개 | 첫 화면, 결과, 커뮤니티 목록, 인기글, 글, 글쓰기, 작동 원리 |

## C. 데이터 구조 (ERD)

서버는 데이터베이스 없이 파일로 일한다. 작업 하나가 폴더 하나이고, 추천 목록도 폴더다. 커뮤니티 두 표(POST, COMMENT)는
[약속서](app/community-api.md)에 적은 Django 모델이고, 서버에는 아직 없다.

```mermaid
erDiagram
    JOB ||--o| EMBEDDING : "3D를 만들 때 같이 나옴"
    CATALOG_ITEM ||--|| EMBEDDING : "가짐"
    JOB }o--o{ CATALOG_ITEM : "닮은 물체 (내적 상위 5개)"
    POST |o--o| JOB : "붙인 3D"
    POST ||--o{ COMMENT : "댓글"
    COMMENT |o--o{ COMMENT : "답글"
    JOB {
        string id PK "data/jobs/ID/"
        string status "queued, running, done, failed"
        string owner "브라우저 쿠키 토큰"
        file model "model.ply, glb, stl"
        file camera "model_camera.json"
        time done_at "1시간 뒤 지움"
    }
    CATALOG_ITEM {
        string id PK "data/catalog/NAME/"
        file thumb "thumb.jpg"
        file model "model.ply"
    }
    EMBEDDING {
        float vector "1280개, 길이 1"
    }
    POST {
        int id PK
        string tag "show, tip, ask"
        string title "60자"
        text body "3000자"
        string nickname "12자"
        string password_hash
        int up
        int down
        string job_id FK
    }
    COMMENT {
        int id PK
        int post_id FK
        int parent_id FK
        string nickname
        string password_hash
        text body "500자"
        bool deleted
    }
```

## D. 추천 알고리즘

1. 3D를 만들 때 모델은 사진을 DINOv3(ViT-H+/16)로 읽는다. 그 결과 중 사진 전체를 요약하는 클래스 토큰 하나(숫자 1,280개)를
   꺼내 길이를 1로 맞춘다. 3D를 만드는 김에 나오는 값이라 추가 계산이 없다.
2. 추천 목록의 물체마다 같은 방법으로 만든 벡터가 있다. 목록은 데모 6개(3D 있음)이고, 여기에 Google Scanned Objects 830개(사진만)를 더한다. 그 벡터도 서비스와 같은 `IdolLite.embed()`로 만든다(Orbit `scripts/embed_catalog.py`).
3. 두 벡터를 짝끼리 곱해 더한다(내적 = 코사인 유사도). 1에 가까울수록 닮았다. 높은 순서로 5개를 돌려준다.
4. 화면은 1위 점수가 0.2보다 낮으면 "추천 목록에 아직 비슷한 물체가 없습니다"라고 말하고, 가까운 3개를 흐리게 보여 준다.
   0.2는 데모 사진을 눈으로 보고 정한 값이다.
5. 3D 파일이 없는 물체(사진만 있는 항목)는 사진과 이유를 보여 주고 목록에 "사진" 표시를 붙인다.

## E. 핵심 기능

| 기능 | 설명 |
|---|---|
| 사진 → 3D | 사진을 고르거나 끌어다 놓으면 서버 대기열에 들어간다. 순번과 예상 시간을 보여 주고, 끝나면 3D가 사진에서 떠오르듯 나타난다 |
| 3D 보기 | 끌어서 돌리고, 처음 시점, 자동 회전. 휴대폰과 컴퓨터 모두 |
| 내려받기 | GLB(색 있음), STL(3D 프린터, 크기 mm 표시). 결과는 1시간 보관된다는 안내 |
| 닮은 물체 | 위 D. 누르면 그 물체를 3D 창에서 본다 |
| 커뮤니티 | 로그인 없이 닉네임과 비밀번호로 글·댓글·답글, 추천·비추천, 인기글, 말머리(결과 자랑·촬영 팁·질문), 검색. 결과 화면에서 "커뮤니티에 올리기"로 내 3D를 붙인다 |
| 작동 원리 | 경량화 단계별 속도와 추천 방식을 그림과 숫자로 설명(#/about) |
| 밝은·어두운 화면 | 시스템 설정을 따르고, 설정 버튼으로 바꿀 수 있다 |

## F. 생성형 AI 활용

- **서비스 자체가 생성형 AI다.** 사진 한 장에서 보이지 않는 뒤쪽까지 채워 3D 가우시안을 만드는 디퓨전 모델 Idol을 쓴다.
- **경량화가 우리 몫이다.** 원본은 한 장에 66.5초였다. int8 양자화 + 10스텝으로 11.7초(5.7배), 스텝 증류(K=10)로
  8.1초(8.2배)가 됐다. 사진 시점에 카메라를 다시 맞추는 실험으로 겹침(IoU)이 0.35에서 0.95로 올랐지만, 시간이 더 들어
  서비스에서는 꺼 두었다. 자세한 실험은 [Orbit README의 결과 보고서](https://github.com/packetways/Orbit#결과-보고서-2026-12-11).
- **개발에 쓴 AI 도구.** Claude Code가 학습·평가 코드와 이 웹 화면 코드를 함께 썼다. 무엇을 할지, 결과를 받아들일지는
  팀원이 정했다.

## G. 서비스 주소와 실행 화면

**https://orbit.radish-mu.cloud**

| 첫 화면 | 기다리기 |
|---|---|
| ![첫 화면](docs/shots/1-home.jpg) | ![기다리기](docs/shots/2-wait.jpg) |
| **결과와 닮은 물체** | **커뮤니티 글** |
| ![결과](docs/shots/3-result.jpg) | ![커뮤니티](docs/shots/4-community.jpg) |

![휴대폰 화면](docs/shots/5-mobile.jpg)

위 그림은 같은 주소와 같은 답을 주는 가짜 서버로 찍었다(3D 대신 사진이 보이는 칸이 있다). 커뮤니티는 서버 API가 생기기 전이라
예시 글이다.

## H. 브랜치·커밋 규칙과 키 관리

**브랜치.** `main`은 서비스에 올라간 상태다. 일은 작업 브랜치에서 하고 PR로 합친다. 합치기는 김윤석이 확인한 뒤에 한다.
예: [Orbit-frontend PR #1](https://github.com/packetways/Orbit-frontend/pull/1),
[Orbit PR #1](https://github.com/packetways/Orbit/pull/1).

**커밋 메시지.** 첫 줄에 무엇을 바꿨는지 한국어로, 지시 번호가 있으면 괄호에 적는다. 본문에 바꾼 것을 목록으로, 확인한
방법을 적는다. 예:

```
서브안 세 가지 적용 (design/sub-mockups)

- 닮은 물체: 누르면 사진부터 띄우고 3D가 오면 바꿈 ...
- 대비: 꺼진 점 2.9 -> 3.7:1, 입력 칸 테두리 1.3 -> 3.5:1 (WCAG 1.4.11)
```

**커밋 화면.** 세 저장소의 GitHub 커밋 목록이다(12/21). GitLab 13-pjt에 올린 뒤에는 그 화면으로 바꾼다.

| Orbit-frontend (작업 브랜치) | Orbit | Orbit-backend |
|---|---|---|
| ![Orbit-frontend 커밋](docs/shots/commits-Orbit-frontend.jpg) | ![Orbit 커밋](docs/shots/commits-Orbit.jpg) | ![Orbit-backend 커밋](docs/shots/commits-Orbit-backend.jpg) |

**키 관리.** 외부 서비스 키가 없다. Django `SECRET_KEY`는 서버가 켜질 때마다 새로 만든다. 커뮤니티 비밀번호는 서버에
해시로만 두도록 [약속서](app/community-api.md)에 적었고, 브라우저에는 닉네임만 기억한다.

## 들어 있는 것

| 폴더 | 내용 |
|---|---|
| `app/` | 화면. Vue 3.5를 빌드 없이 쓴다. 사진 고르기 → 기다리기 → 3D 보기·내려받기(GLB, STL)·닮은 물체. 자세한 설명은 [app/README.md](app/README.md) |
| `viewer/` | 3D 뷰어 `viewer.js`(three.js + Spark, 가우시안 `.ply`)와 시험 페이지 둘 |
| `mock/` | 백엔드와 같은 주소, 같은 JSON으로 답하는 가짜 서버(파이썬 표준 라이브러리만). [mock/README.md](mock/README.md) |
| `vendor/` | Vue, three.js, Spark, 글꼴. 인터넷이 막힌 시연장에서도 돌도록 CDN 대신 같이 둔다 |

서버와는 [docs/api.md](https://github.com/packetways/Orbit/blob/main/docs/api.md)의 약속대로만 말한다. 서버 주소를 아는 파일은
`app/api.js` 하나다.

## 띄우기

빌드 단계가 없다. 이 폴더를 정적 파일로 내주면 된다. 주소는 `/app/`이다.

**화면만 보기.** 첫 화면까지는 서버 없이 보인다. 사진을 올리면 백엔드가 없어서 "서버가 요청을 처리하지 못했습니다"가 나온다.

```powershell
python -m http.server 8799     # http://localhost:8799/app/
```

**진짜 백엔드에 붙이기.**

- 같은 주소에서 이 폴더를 내주면 그대로 붙는다.
- 다른 주소의 백엔드라면 페이지 주소 뒤에 `?api=http://백엔드주소`를 붙인다. 그 서버가 이 페이지 주소를 CORS로 허락해야 한다.

**유리 모양 시험 (12/15).** 주소 뒤에 `?look=glass`를 붙이면 유리 모양을 얹는다. 붙이지 않으면 기본 화면이다.
설명은 [app/README.md의 "유리 모양 시험"](app/README.md#유리-모양-시험-1215-보고-54-lookglass).

**가짜 백엔드로 끝까지 해 보기.**

- 가짜 서버는 미리 만든 결과(.ply, GLB, STL)를 돌려준다.
- 결과 파일은 크기가 커서 Orbit에도 올리지 않았다. 결과를 만든 컴퓨터에만 있다.
- 그 컴퓨터에서 Orbit 폴더를 `--root`로 알려 준다.
- `prepare.py`는 numpy와 Pillow가 필요하다(Orbit의 `.venv`).

```powershell
python mock\prepare.py --root ..\Orbit     # 예제 목록을 samples\mock\에 만든다 (git에 안 올라감)
python mock\server.py --root ..\Orbit      # http://localhost:8797/app/
python mock\check.py --root ..\Orbit       # 다른 창에서: 약속대로 답하는지 31가지 점검(동영상까지 켜면 36가지)
```

## 테스트

화면 점검을 한 줄로 돌린다. 진짜 서버에는 닿지 않는다. 이 폴더를 테스트가 직접 내주고, `/api/v1`과 `/media` 요청은 테스트 안의 가짜 서버가 답한다. 3D도 테스트가 작은 공 모양으로 만들어 쓴다. Node 18 이상과 Playwright의 Chromium이 필요하다.

```bash
npm --prefix tests install && npx --prefix tests playwright install chromium   # 처음 한 번
npm --prefix tests test            # 전부: 8가지 모양(기본·유리 × 밝게·어둡게 × 375·1440px) × 15개 화면
npm --prefix tests run quick       # 빠르게: 2가지 모양만
npm --prefix tests run shots       # 화면 사진도 tests/results/shots/에 남김
```

- 화면 15개: 첫 화면, 사진 고른 뒤, 대기, 처리 중, 결과, 3D 없는 닮은 물체, 설정, 없는 작업, 실패한 작업, 서버 꺼짐, 커뮤니티 목록·인기글·글·글쓰기, 작동 원리.
- 화면마다 검사하는 것:
  - 가로 넘침
  - 콘솔 오류
  - 누르는 곳 44px (예시 점은 24px 최소 기준)
  - 글자 대비 4.5:1 (큰 글자는 3:1)
  - 유리(backdrop-filter)가 조작 부품에만 쓰였는지
- 흐름: 아래 표의 9가지.
- 결과는 `tests/results/summary.md`에 쓴다. 하나라도 걸리면 실패로 끝난다(종료 코드 1).

마지막 결과 (2026-12-21T08:02, 전체 실행):

| 검사 | 통과 화면 | 걸린 화면 |
|---|---|---|
| 넘침 없음 | 120 | 0 |
| 콘솔 오류 없음 | 120 | 0 |
| 누르는 곳 44px | 120 | 0 |
| 대비 4.5:1 | 120 | 0 |
| 유리는 조작에만 | 120 | 0 |

| 흐름 | 결과 | 참고 |
|---|---|---|
| 사진 → 대기 → 처리 중 → 결과 | 통과 | 대기 "대기열", 결과 true |
| 결과 3D 보기가 뜸 | 통과 |  |
| 닮은 물체 목록 | 통과 | 5개 |
| GSO 사진 출처 줄 | 통과 |  |
| 3D 없는 닮은 물체 → 사진과 안내 | 통과 |  |
| 없는 작업 → 이유를 말함 | 통과 |  |
| 실패한 작업 → 만들지 못했습니다 | 통과 |  |
| 서버 꺼짐 줄 → 켜지면 사라짐 | 통과 |  |
| 커뮤니티 예시 모드(서버에 없으면 예시 글) | 통과 |  |

## 라이선스

- 이 저장소의 코드: Apache-2.0([LICENSE](LICENSE)).
- `vendor/`의 파일은 각자의 라이선스를 따른다. Vue, three.js, Spark는 MIT, Draco 해독기는 Apache-2.0, 글꼴은 SIL OFL 1.1이다.
  파일마다의 출처와 판은 [vendor/README.md](vendor/README.md)에 있다.
- 첫 화면의 사진(`app/media/showcase/`)은 Idol 데모 이미지로 만든 우리 3D 결과를 찍은 것이다. 출처는 [NOTICE](NOTICE)에 있다.
