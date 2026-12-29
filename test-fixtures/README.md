# test-fixtures (E2E 검증 전용 — 앱 배포물에 포함되지 않음)

`npm run verify`의 실제 DWG 업로드 검증에 쓰는 공개 테스트 도면입니다. 라이선스를 존중해 저장소에는 커밋하지 않아도 되며(`.gitignore`), 없으면 해당 검증 5개는 자동으로 건너뜁니다.

| 파일 | 출처 | 비고 |
| --- | --- | --- |
| `leader_2007.dwg` | https://github.com/mlightcad/libredwg-web (bindings/javascript/test/fixtures/leader_2007.dwg) | AutoCAD 2007 (AC1021), MTEXT·LEADER |
| `sample_2000.dwg` | https://github.com/LibreDWG/libredwg (test/test-data/sample_2000.dwg) | AutoCAD 2000 (AC1015), LINE·CIRCLE·TEXT·LWPOLYLINE |
| `example_2007.dwg` | https://github.com/LibreDWG/libredwg (test/test-data/example_2007.dwg) | AutoCAD 2007 (AC1021), INSERT·DIMENSION·HATCH 등 57 엔티티 |
| `piping-sample-euckr.dxf` | 이 프로젝트에서 생성 | `public/samples/piping-sample.dxf`를 CP949(EUC-KR)로 인코딩한 것 (인코딩 자동 판별 검증용) |
| `bad.dwg` | 이 프로젝트에서 생성 | DWG 시그니처가 아닌 더미 파일 (오류 안내 검증용) |

다시 받으려면:

```bash
curl -sSL -o leader_2007.dwg  https://raw.githubusercontent.com/mlightcad/libredwg-web/master/bindings/javascript/test/fixtures/leader_2007.dwg
curl -sSL -o sample_2000.dwg https://raw.githubusercontent.com/LibreDWG/libredwg/master/test/test-data/sample_2000.dwg
curl -sSL -o example_2007.dwg https://raw.githubusercontent.com/LibreDWG/libredwg/master/test/test-data/example_2007.dwg
python3 -c "open('piping-sample-euckr.dxf','wb').write(open('../public/samples/piping-sample.dxf',encoding='utf-8').read().encode('cp949'))"
printf 'this is not a dwg file' > bad.dwg
```
