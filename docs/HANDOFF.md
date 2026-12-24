# TripFlow (출장관리앱) AI 인수인계 가이드 (HANDOFF)

이 문서는 **Claude Code, Cursor, Antigravity 등 다른 AI 코딩 에이전트**가 이 저장소(`swstefanjung-star/business-trip-manager`)를 이어서 개발할 때 즉시 맥락을 파악할 수 있도록 정리한 가이드입니다.

---

## 1. 프로젝트 개요 및 배포 구조

- **저장소**: `https://github.com/swstefanjung-star/business-trip-manager` (**PUBLIC** — GitHub Free에서 GitHub Pages 호스팅을 유지하기 위해 공개 상태 유지 중)
- **라이브 웹/모바일 PWA URL**: `https://swstefanjung-star.github.io/business-trip-manager/`
- **자동 배포**: `main` 브랜치에 `git push` 하면 `.github/workflows/deploy-pages.yml`이 자동으로 빌드·배포됩니다.
- **기술 스택**: React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + IndexedDB (`src/services/storage/localDb.ts`) + Supabase Free (`src/services/storage/supabaseSync.ts`) + Electron (`electron/main.cjs`)

---

## 2. 절대 준수 보안 규칙 (PUBLIC 저장소)

이 저장소는 공개(Public)이므로 **개인정보(PII)와 비밀번호/API 키를 절대 소스코드에 넣지 마세요.**
- 성명, 영문명, 여권번호, 예약번호(PNR), 항공권 번호, 법인카드 번호, 개인 전화번호, 사번 등은 **오직 Supabase DB(RLS 로그인 사용자 전용)에만 저장**합니다.
- 커밋 전 반드시 `npm run build` 성공 확인 및 PII 검색을 실행하세요.
- `tsconfig.tsbuildinfo`가 빌드 시 수정되면 커밋에서 제외(`git checkout -- tsconfig.tsbuildinfo`)합니다.

---

## 3. Supabase 클라우드 구조

- **테이블 스키마**: `supabase/schema.sql` 참조
- **핵심 확장 컬럼**:
  - `allowance_policies.meal_type` (`'cap' | 'fixed'`)
  - `trips.settlement_meta` (`jsonb`): 대표자 일괄 수령·배분(`payoutMode`, `distributions`), ERP 정산서(`erp`), 출장 전·후 체크리스트(`checklist`) 저장
  - `trip_applications.form_data` (`jsonb`): AD-022 출장신청서 확장 필드 저장
- **RLS**: 모든 테이블은 `auth.uid() = user_id` 기준으로 본인 데이터만 조회·수정됩니다.
- **참고**: 다른 AI에서 DB 데이터를 직접 조회·수정하려면 Supabase MCP 연결 또는 Supabase 대시보드 SQL Editor 사용이 필요합니다.

---

## 4. 현재 구현 완료된 핵심 기능

1. **QHSEI-030(R6) 출장경비지침서 반영 (`src/utils/allowanceCalc.ts`, `PoliciesAndDirectoryView.tsx`)**
   - 11개 직급 × 3개 지역(국내 / 해외 특별 22개국 / 해외 일반) = 33개 기준표, 전체 수정 가능 + 기본값 복원
   - 내 직급 설정 및 진급 시 변경 + 준비중 출장 제수당 자동 재계산
   - 국내 자차 마일리지 단가 설정(기본 240원/km) 및 계산기, 식비·숙박비 한도 초과 경고
2. **대표 일괄 정산·수령 후 배분 (`ExpensesAndAllowanceTab.tsx`)**
   - 다수 출장 시 대표자가 회사에서 일괄 수령 후 출장자별 배분액·배분 완료 체크·잔액 추적
   - AD-023 출력 양식 (①총액 - ②법인카드 - ③가지급금 + 배분 명세표)
3. **회사 ERP `출장경비정산서_hiair` 연동 (`ErpSettlementForm.tsx`, `src/utils/erpSettlement.ts`)**
   - 49개 전체 컬럼 입력/CSV 내보내기, 좌측 4구분(`교통비·식음료대·숙박비·기타`) 요약, 우측 5컬럼 세부내역(`사용일자·금액·카드번호·비고·출장비구분`, 개인결제는 자동 `법인카드 미사용`) TSV 복사(ERP 붙여넣기용) 및 CSV 다운로드
4. **출장 전·후 자동 연동 체크리스트 (`TripChecklistTab.tsx`, `src/utils/tripChecklist.ts`)**
   - 항공권·호텔확약서·여권·일정·제수당·영수증·보고서·ERP 전표·지급·배분·PC 이관 등 데이터가 정리되면 자동으로 `완성` 표기 + 수동 체크/제외/직접 항목 추가 지원
5. **샘플 데이터 제거 완료**: 더 이상 Tokyo 데모 데이터를 자동 생성하지 않습니다.

---

## 5. 로컬 개발 및 배포 명령어

```bash
git clone https://github.com/swstefanjung-star/business-trip-manager.git
cd business-trip-manager
npm ci
npm run dev      # 로컬 개발 서버
npm run build    # TypeScript 검사 + 프로덕션 빌드
git checkout -- tsconfig.tsbuildinfo
git add <수정파일> && git commit -m "feat: ..." && git push origin main
```
