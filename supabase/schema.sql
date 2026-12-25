-- ============================================================================
-- TripFlow 출장관리앱 Supabase Free 스키마 (신용카드 등록 불필요)
-- Best Practices 적용:
--  - 모든 테이블 RLS 활성화 + TO authenticated + (select auth.uid()) = user_id
--  - 외래키 및 user_id 인덱스 적용
--  - Storage upsert 지원을 위해 SELECT/INSERT/UPDATE/DELETE 4개 정책 모두 적용
-- ============================================================================

-- 1. 회사 직급별·지역등급별 제수당 기준표
create table if not exists public.allowance_policies (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  rank text not null,
  region_grade text not null check (region_grade in ('domestic', 'overseas_a', 'overseas_b', 'overseas_c')),
  currency text not null default 'KRW',
  daily_allowance numeric not null default 0,
  meal_allowance numeric not null default 0,
  meal_type text not null default 'cap' check (meal_type in ('cap', 'fixed')),
  lodging_allowance numeric not null default 0,
  lodging_type text not null default 'cap' check (lodging_type in ('cap', 'fixed')),
  prep_allowance numeric not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. 자주 동행하는 사내 출장자 주소록
create table if not exists public.member_directory (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name_kr text not null,
  name_en text not null default '',
  department text not null default '',
  rank text not null default '',
  phone text not null default '',
  email text not null default '',
  emergency_contact text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now()
);

-- 3. 출장 마스터
create table if not exists public.trips (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  purpose text not null default '',
  destination_country text not null default '',
  destination_city text not null default '',
  region_grade text not null default 'domestic',
  organization text not null default '',
  start_date date not null,
  end_date date not null,
  status text not null default 'preparing'
    check (status in ('preparing', 'in_progress', 'settling', 'waiting_payment', 'paid_ready_archive', 'archived')),
  default_currency text not null default 'KRW',
  default_exchange_rate numeric not null default 1,
  advance_payment_krw numeric not null default 0,
  corp_submitted boolean not null default false,
  personal_submitted boolean not null default false,
  payment_completed boolean not null default false,
  payment_date text not null default '',
  payment_amount_krw numeric not null default 0,
  archived_at text not null default '',
  archive_checksum text not null default '',
  cloud_storage_cleaned boolean not null default false,
  notes text not null default '',
  settlement_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. 출장별 참여 인원
create table if not exists public.trip_members (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  directory_id text,
  name_kr text not null,
  name_en text not null default '',
  department text not null default '',
  rank text not null default '',
  role text not null default 'companion' check (role in ('leader', 'companion', 'local_join')),
  phone text not null default '',
  email text not null default '',
  emergency_contact text not null default '',
  notes text not null default ''
);

-- 5. 출장신청서
create table if not exists public.trip_applications (
  trip_id text primary key references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  document_no text not null default '',
  purpose_detail text not null default '',
  expected_outline text not null default '',
  remarks text not null default '',
  status text not null default 'draft' check (status in ('draft', 'completed')),
  form_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 6. 여권 정보
create table if not exists public.passports (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  trip_member_id text references public.trip_members(id) on delete set null,
  passport_number text not null default '',
  english_name text not null default '',
  issue_date text not null default '',
  expiry_date text not null default '',
  file_id text,
  file_name text,
  notes text not null default ''
);

-- 7. 항공권
create table if not exists public.flights (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  trip_member_id text references public.trip_members(id) on delete set null,
  segment_type text not null default 'outbound',
  airline text not null default '',
  flight_no text not null default '',
  pnr text not null default '',
  departure_airport text not null default '',
  departure_terminal text not null default '',
  departure_gate text not null default '',
  departure_time text not null default '',
  arrival_airport text not null default '',
  arrival_terminal text not null default '',
  arrival_gate text not null default '',
  arrival_time text not null default '',
  seat_no text not null default '',
  aircraft_type text not null default '',
  seat_layout text not null default '',
  baggage_info text not null default '',
  file_id text,
  file_name text,
  synced_schedule_id text
);

-- 8. 입출국 유의사항 및 체크리스트
create table if not exists public.entry_notes (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  category text not null default 'checklist',
  title text not null,
  detail text not null default '',
  checked boolean not null default false,
  pinned boolean not null default false
);

-- 9. 시간대별 일정
create table if not exists public.schedules (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  date date not null,
  start_time text not null,
  end_time text not null,
  type text not null default 'other',
  title text not null,
  location text not null default '',
  address text not null default '',
  participant_ids jsonb not null default '[]'::jsonb,
  notes text not null default '',
  linked_flight_id text,
  linked_restaurant_id text
);

-- 10. 이동경로 및 이동수단
create table if not exists public.routes (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  date text not null default '',
  origin text not null,
  destination text not null,
  mode text not null default 'subway_bus',
  duration_minutes int not null default 0,
  reservation_no text not null default '',
  estimated_cost_krw numeric not null default 0,
  file_id text,
  file_name text,
  notes text not null default ''
);

-- 11. 방문지 추천 식당
create table if not exists public.restaurants (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  name text not null,
  cuisine text not null default '',
  address text not null default '',
  price_range text not null default '',
  tag text not null default 'team',
  recommended_menu text not null default '',
  opening_hours text not null default '',
  reserved boolean not null default false,
  rating int not null default 0,
  notes text not null default ''
);

-- 12. 회의별 회의록 (문자/음성)
create table if not exists public.meeting_minutes (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  schedule_id text references public.schedules(id) on delete set null,
  title text not null,
  date text not null default '',
  start_time text not null default '',
  location text not null default '',
  internal_attendee_ids jsonb not null default '[]'::jsonb,
  external_attendees text not null default '',
  agenda text not null default '',
  discussion text not null default '',
  decisions text not null default '',
  action_items jsonb not null default '[]'::jsonb,
  transcript text not null default '',
  audio_file_id text,
  audio_file_name text,
  audio_duration_sec int,
  audio_bookmarks jsonb not null default '[]'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 13. 출장 경비 및 영수증 (법인카드 / 개인카드 / 개인현금 / 회사 직접결제-정산제외)
create table if not exists public.expenses (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  date date not null,
  settlement_type text not null check (settlement_type in ('corporate_card', 'personal_card', 'personal_cash', 'company_direct')),
  trip_member_id text references public.trip_members(id) on delete set null,
  category text not null default 'other',
  merchant text not null default '',
  currency text not null default 'KRW',
  amount_original numeric not null default 0,
  exchange_rate numeric not null default 1,
  amount_krw numeric not null default 0,
  krw_manual_override boolean not null default false,
  card_label text not null default '',
  approval_no text not null default '',
  attendees text not null default '',
  schedule_id text,
  purpose text not null default '',
  receipt_status text not null default 'missing' check (receipt_status in ('attached', 'missing', 'not_required')),
  receipt_file_id text,
  receipt_file_name text,
  settlement_status text not null default 'draft' check (settlement_status in ('draft', 'submitted', 'settled'))
);

-- 14. 출장자별 제수당 산정 내역
create table if not exists public.trip_allowances (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  trip_member_id text not null references public.trip_members(id) on delete cascade,
  rank text not null default '',
  region_grade text not null default 'domestic',
  days_count int not null default 1,
  nights_count int not null default 0,
  currency text not null default 'KRW',
  exchange_rate numeric not null default 1,
  daily_unit numeric not null default 0,
  meal_unit numeric not null default 0,
  lodging_unit numeric not null default 0,
  prep_amount numeric not null default 0,
  deducted_meal_days int not null default 0,
  deducted_lodging_nights int not null default 0,
  manual_adjustment_krw numeric not null default 0,
  adjustment_reason text not null default '',
  total_krw numeric not null default 0,
  status text not null default 'draft' check (status in ('draft', 'submitted', 'paid'))
);

-- 15. 출장결과보고서
create table if not exists public.trip_reports (
  trip_id text primary key references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  summary text not null default '',
  daily_highlights text not null default '',
  meeting_outcomes text not null default '',
  follow_up_plan text not null default '',
  issues_and_suggestions text not null default '',
  status text not null default 'draft' check (status in ('draft', 'completed')),
  form_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 16. 파일 메타데이터 인덱스 (용량 추적 및 아카이브/삭제용)
create table if not exists public.trip_files (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  trip_id text not null references public.trips(id) on delete cascade,
  folder text not null check (folder in ('passports', 'tickets', 'meetings', 'receipts')),
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null default 0,
  storage_path text not null,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 인덱스 (조회 성능 및 RLS user_id 필터 최적화)
-- ============================================================================
create index if not exists idx_allowance_policies_user on public.allowance_policies (user_id);
create index if not exists idx_member_directory_user on public.member_directory (user_id);
create index if not exists idx_trips_user_start on public.trips (user_id, start_date desc);
create index if not exists idx_trip_members_trip on public.trip_members (trip_id);
create index if not exists idx_trip_members_user on public.trip_members (user_id);
create index if not exists idx_passports_trip on public.passports (trip_id);
create index if not exists idx_passports_member on public.passports (trip_member_id);
create index if not exists idx_flights_trip on public.flights (trip_id);
create index if not exists idx_flights_member on public.flights (trip_member_id);
create index if not exists idx_entry_notes_trip on public.entry_notes (trip_id);
create index if not exists idx_schedules_trip_date on public.schedules (trip_id, date);
create index if not exists idx_routes_trip on public.routes (trip_id);
create index if not exists idx_restaurants_trip on public.restaurants (trip_id);
create index if not exists idx_meeting_minutes_trip on public.meeting_minutes (trip_id);
create index if not exists idx_meeting_minutes_schedule on public.meeting_minutes (schedule_id);
create index if not exists idx_expenses_trip_date on public.expenses (trip_id, date);
create index if not exists idx_expenses_member on public.expenses (trip_member_id);
create index if not exists idx_trip_allowances_trip on public.trip_allowances (trip_id);
create index if not exists idx_trip_allowances_member on public.trip_allowances (trip_member_id);
create index if not exists idx_trip_files_trip on public.trip_files (trip_id);
create index if not exists idx_trip_files_user on public.trip_files (user_id);

-- ============================================================================
-- RLS (Row Level Security): TO authenticated + (select auth.uid()) = user_id
-- ============================================================================
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'allowance_policies', 'member_directory', 'trips', 'trip_members',
    'trip_applications', 'passports', 'flights', 'entry_notes',
    'schedules', 'routes', 'restaurants', 'meeting_minutes',
    'expenses', 'trip_allowances', 'trip_reports', 'trip_files'
  ]
  loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "owner_all_%I" on public.%I;', tbl, tbl);
    execute format('drop policy if exists "owner_select_%I" on public.%I;', tbl, tbl);
    execute format('drop policy if exists "owner_insert_%I" on public.%I;', tbl, tbl);
    execute format('drop policy if exists "owner_update_%I" on public.%I;', tbl, tbl);
    execute format('drop policy if exists "owner_delete_%I" on public.%I;', tbl, tbl);

    execute format(
      'create policy "owner_select_%I" on public.%I for select to authenticated using ((select auth.uid()) = user_id);',
      tbl, tbl
    );
    execute format(
      'create policy "owner_insert_%I" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id);',
      tbl, tbl
    );
    execute format(
      'create policy "owner_update_%I" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);',
      tbl, tbl
    );
    execute format(
      'create policy "owner_delete_%I" on public.%I for delete to authenticated using ((select auth.uid()) = user_id);',
      tbl, tbl
    );
  end loop;
end $$;

-- ============================================================================
-- Private Storage Bucket (trip-files) 생성 및 소유자 전용 RLS 정책
-- (upsert 지원을 위해 SELECT / INSERT / UPDATE / DELETE 4개 모두 부여)
-- 경로 규칙: {user_id}/{trip_id}/{folder}/{file_id}_{file_name}
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('trip-files', 'trip-files', false)
on conflict (id) do nothing;

drop policy if exists "trip_files_owner_select" on storage.objects;
create policy "trip_files_owner_select"
  on storage.objects for select to authenticated
  using (bucket_id = 'trip-files' and (select auth.uid())::text = (storage.foldername(name))[1]);

drop policy if exists "trip_files_owner_insert" on storage.objects;
create policy "trip_files_owner_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-files' and (select auth.uid())::text = (storage.foldername(name))[1]);

drop policy if exists "trip_files_owner_update" on storage.objects;
create policy "trip_files_owner_update"
  on storage.objects for update to authenticated
  using (bucket_id = 'trip-files' and (select auth.uid())::text = (storage.foldername(name))[1])
  with check (bucket_id = 'trip-files' and (select auth.uid())::text = (storage.foldername(name))[1]);

drop policy if exists "trip_files_owner_delete" on storage.objects;
create policy "trip_files_owner_delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'trip-files' and (select auth.uid())::text = (storage.foldername(name))[1]);
