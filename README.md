# Orbit-frontend

사진 한 장을 올리면 손으로 돌려 볼 수 있는 3D가 되는 웹 화면이다. 휴대폰과 컴퓨터에서 같은 페이지가 폭에 따라 모양을 바꾸고,
밝은 화면과 어두운 화면이 있다. 3D를 만드는 모델과 실험 기록은 [packetways/Orbit](https://github.com/packetways/Orbit)에 있다.
이 저장소는 그곳의 `frontend/` 폴더를 커밋 기록째 떼어 온 것이다(12/15).

![첫 화면(컴퓨터, 휴대폰), 바닥 그림자가 있는 결과 화면, 첫 화면 스쿠터의 사진 18장](https://raw.githubusercontent.com/packetways/Orbit/main/results/grids/app/app_v8_default.jpg)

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
python mock\check.py --root ..\Orbit       # 다른 창에서: 약속대로 답하는지 30가지 점검
```

## 라이선스

- 이 저장소의 코드: Apache-2.0([LICENSE](LICENSE)).
- `vendor/`의 파일은 각자의 라이선스를 따른다. Vue, three.js, Spark는 MIT, Draco 해독기는 Apache-2.0, 글꼴은 SIL OFL 1.1이다.
  파일마다의 출처와 판은 [vendor/README.md](vendor/README.md)에 있다.
- 첫 화면의 사진(`app/media/showcase/`)은 Idol 데모 이미지로 만든 우리 3D 결과를 찍은 것이다. 출처는 [NOTICE](NOTICE)에 있다.
