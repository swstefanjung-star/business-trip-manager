import {
  ActionItem,
  AllowancePolicy,
  AudioBookmark,
  EntryNoteItem,
  ExpenseItem,
  FileFolder,
  FlightRecord,
  HotelReservation,
  MeetingAttachment,
  MeetingMinute,
  MemberDirectoryEntry,
  PassportRecord,
  RelatedDocItem,
  RestaurantItem,
  RouteSegment,
  ScheduleItem,
  StoredFileMeta,
  Trip,
  TripAllowanceItem,
  TripApplication,
  TripBundle,
  TripMember,
  TripReport,
} from '../../types/trip';
import {
  getFileBlob,
  listAllowancePolicies,
  listFilesForTrip,
  listMemberDirectory,
  listTripBundles,
  saveAllowancePolicy,
  saveFileBlob,
  saveMemberDirectoryEntry,
  saveTripBundle,
} from './localDb';
import { getSupabaseClient } from './supabaseClient';

async function requireAuth() {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase 연결 정보가 설정되지 않았습니다.');
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error('먼저 [클라우드 설정]에서 Supabase 계정에 로그인해 주세요.');
  return { client, userId: data.user.id };
}

/**
 * 단일 출장(모든 하위 테이블 + Private Storage 첨부파일)을 Supabase 클라우드에 전체 Push
 */
export async function pushFullTripToSupabase(bundle: TripBundle): Promise<{ ok: boolean; message: string }> {
  try {
    const { client, userId } = await requireAuth();
    const t = bundle.trip;

    // 1. trips 마스터 upsert
    const { error: tripErr } = await client.from('trips').upsert({
      id: t.id,
      user_id: userId,
      title: t.title,
      purpose: t.purpose,
      destination_country: t.destinationCountry,
      destination_city: t.destinationCity,
      region_grade: t.regionGrade,
      organization: t.organization,
      start_date: t.startDate,
      end_date: t.endDate,
      status: t.status,
      default_currency: t.defaultCurrency,
      default_exchange_rate: t.defaultExchangeRate,
      advance_payment_krw: t.advancePaymentKrw,
      corp_submitted: t.corpSubmitted,
      personal_submitted: t.personalSubmitted,
      payment_completed: t.paymentCompleted,
      payment_date: t.paymentDate,
      payment_amount_krw: t.paymentAmountKrw,
      archived_at: t.archivedAt,
      archive_checksum: t.archiveChecksum,
      cloud_storage_cleaned: t.cloudStorageCleaned,
      notes: t.notes,
      settlement_meta: t.settlementMeta || {},
      updated_at: new Date().toISOString(),
    });
    if (tripErr) throw tripErr;

    // 2. trip_members 먼저 동기화 (passports/flights/expenses/allowances가 참조)
    await replaceChildRows(
      client,
      'trip_members',
      userId,
      t.id,
      bundle.members.map((m) => ({
        id: m.id,
        user_id: userId,
        trip_id: t.id,
        directory_id: m.directoryId || null,
        name_kr: m.nameKr,
        name_en: m.nameEn,
        department: m.department,
        rank: m.rank,
        role: m.role,
        phone: m.phone,
        email: m.email,
        emergency_contact: m.emergencyContact,
        notes: m.notes,
      }))
    );

    // 3. schedules 동기화 (meeting_minutes가 참조)
    await replaceChildRows(
      client,
      'schedules',
      userId,
      t.id,
      bundle.schedules.map((s) => ({
        id: s.id,
        user_id: userId,
        trip_id: t.id,
        date: s.date,
        start_time: s.startTime,
        end_time: s.endTime,
        type: s.type,
        title: s.title,
        location: s.location,
        address: s.address,
        participant_ids: s.participantIds,
        notes: s.notes,
        linked_flight_id: s.linkedFlightId || null,
        linked_restaurant_id: s.linkedRestaurantId || null,
      }))
    );

    // 4. 나머지 1:1 / 1:N 테이블 병렬 동기화
    await Promise.all([
      client.from('trip_applications').upsert({
        trip_id: t.id,
        user_id: userId,
        document_no: bundle.application.documentNo,
        purpose_detail: bundle.application.purposeDetail,
        expected_outline: bundle.application.expectedOutline,
        remarks: bundle.application.remarks,
        status: bundle.application.status,
        form_data: {
          tripScope: bundle.application.tripScope,
          applicantDept: bundle.application.applicantDept,
          applicantName: bundle.application.applicantName,
          applicantRank: bundle.application.applicantRank,
          regionDisplay: bundle.application.regionDisplay,
          languageGrade: bundle.application.languageGrade,
          itineraryRows: bundle.application.itineraryRows,
          advanceDetail: bundle.application.advanceDetail,
          advanceAmountText: bundle.application.advanceAmountText,
          cardCheckText: bundle.application.cardCheckText,
          cashierDate: bundle.application.cashierDate,
          cashierName: bundle.application.cashierName,
          formCode: bundle.application.formCode,
          companyFooter: bundle.application.companyFooter,
        },
        updated_at: new Date().toISOString(),
      }),
      client.from('trip_reports').upsert({
        trip_id: t.id,
        user_id: userId,
        summary: bundle.report.summary,
        daily_highlights: bundle.report.dailyHighlights,
        meeting_outcomes: bundle.report.meetingOutcomes,
        follow_up_plan: bundle.report.followUpPlan,
        issues_and_suggestions: bundle.report.issuesAndSuggestions,
        status: bundle.report.status,
        form_data: {
          destinationDisplay: bundle.report.destinationDisplay,
          officialBody: bundle.report.officialBody,
          reportDate: bundle.report.reportDate,
          reporterName: bundle.report.reporterName,
          formCode: bundle.report.formCode,
          companyFooter: bundle.report.companyFooter,
        },
        updated_at: new Date().toISOString(),
      }),
      replaceChildRows(
        client,
        'passports',
        userId,
        t.id,
        bundle.passports.map((p) => ({
          id: p.id,
          user_id: userId,
          trip_id: t.id,
          trip_member_id: p.tripMemberId || null,
          passport_number: p.passportNumber,
          english_name: p.englishName,
          issue_date: p.issueDate,
          expiry_date: p.expiryDate,
          file_id: p.fileId || null,
          file_name: p.fileName || null,
          notes: p.notes,
        }))
      ),
      replaceChildRows(
        client,
        'flights',
        userId,
        t.id,
        bundle.flights.map((f) => ({
          id: f.id,
          user_id: userId,
          trip_id: t.id,
          trip_member_id: f.tripMemberId || null,
          segment_type: f.segmentType,
          airline: f.airline,
          flight_no: f.flightNo,
          pnr: f.pnr,
          departure_airport: f.departureAirport,
          departure_terminal: f.departureTerminal,
          departure_gate: f.departureGate || '',
          departure_time: f.departureTime,
          arrival_airport: f.arrivalAirport,
          arrival_terminal: f.arrivalTerminal,
          arrival_gate: f.arrivalGate || '',
          arrival_time: f.arrivalTime,
          seat_no: f.seatNo,
          aircraft_type: f.aircraftType || '',
          seat_layout: f.seatLayout || '',
          baggage_info: f.baggageInfo,
          file_id: f.fileId || null,
          file_name: f.fileName || null,
          synced_schedule_id: f.syncedScheduleId || null,
        }))
      ),
      replaceChildRows(
        client,
        'entry_notes',
        userId,
        t.id,
        bundle.entryNotes.map((n) => ({
          id: n.id,
          user_id: userId,
          trip_id: t.id,
          category: n.category,
          title: n.title,
          detail: n.detail,
          checked: n.checked,
          pinned: n.pinned,
        }))
      ),
      replaceChildRows(
        client,
        'routes',
        userId,
        t.id,
        bundle.routes.map((r) => ({
          id: r.id,
          user_id: userId,
          trip_id: t.id,
          date: r.date,
          origin: r.origin,
          destination: r.destination,
          mode: r.mode,
          duration_minutes: r.durationMinutes,
          reservation_no: r.reservationNo,
          estimated_cost_krw: r.estimatedCostKrw,
          file_id: r.fileId || null,
          file_name: r.fileName || null,
          notes: r.notes,
        }))
      ),
      replaceChildRows(
        client,
        'restaurants',
        userId,
        t.id,
        bundle.restaurants.map((r) => ({
          id: r.id,
          user_id: userId,
          trip_id: t.id,
          name: r.name,
          cuisine: r.cuisine,
          address: r.address,
          price_range: r.priceRange,
          tag: r.tag,
          recommended_menu: r.recommendedMenu,
          opening_hours: r.openingHours,
          reserved: r.reserved,
          rating: r.rating,
          notes: r.notes,
        }))
      ),
      replaceChildRows(
        client,
        'meeting_minutes',
        userId,
        t.id,
        bundle.meetingMinutes.map((m) => ({
          id: m.id,
          user_id: userId,
          trip_id: t.id,
          schedule_id: m.scheduleId || null,
          title: m.title,
          date: m.date,
          start_time: m.startTime,
          location: m.location,
          internal_attendee_ids: m.internalAttendeeIds,
          external_attendees: m.externalAttendees,
          agenda: m.agenda,
          discussion: m.discussion,
          decisions: m.decisions,
          action_items: m.actionItems,
          transcript: m.transcript,
          audio_file_id: m.audioFileId || null,
          audio_file_name: m.audioFileName || null,
          audio_duration_sec: m.audioDurationSec ?? null,
          audio_bookmarks: m.audioBookmarks,
          attachments: m.attachments,
          updated_at: m.updatedAt || new Date().toISOString(),
        }))
      ),
      replaceChildRows(
        client,
        'expenses',
        userId,
        t.id,
        bundle.expenses.map((e) => ({
          id: e.id,
          user_id: userId,
          trip_id: t.id,
          date: e.date,
          settlement_type: e.settlementType,
          trip_member_id: e.tripMemberId || null,
          category: e.category,
          merchant: e.merchant,
          currency: e.currency,
          amount_original: e.amountOriginal,
          exchange_rate: e.exchangeRate,
          amount_krw: e.amountKrw,
          krw_manual_override: Boolean(e.krwManualOverride),
          card_label: e.cardLabel || '',
          approval_no: e.approvalNo || '',
          attendees: e.attendees || '',
          schedule_id: e.scheduleId || null,
          purpose: e.purpose,
          receipt_status: e.receiptStatus,
          receipt_file_id: e.receiptFileId || null,
          receipt_file_name: e.receiptFileName || null,
          settlement_status: e.settlementStatus,
        }))
      ),
      replaceChildRows(
        client,
        'trip_allowances',
        userId,
        t.id,
        bundle.allowances.map((a) => ({
          id: a.id,
          user_id: userId,
          trip_id: t.id,
          trip_member_id: a.tripMemberId,
          rank: a.rank,
          region_grade: a.regionGrade,
          days_count: a.daysCount,
          nights_count: a.nightsCount,
          currency: a.currency,
          exchange_rate: a.exchangeRate,
          daily_unit: a.dailyUnit,
          meal_unit: a.mealUnit,
          lodging_unit: a.lodgingUnit,
          prep_amount: a.prepAmount,
          deducted_meal_days: a.deductedMealDays,
          deducted_lodging_nights: a.deductedLodgingNights,
          manual_adjustment_krw: a.manualAdjustmentKrw,
          adjustment_reason: a.adjustmentReason,
          total_krw: a.totalKrw,
          status: a.status,
        }))
      ),
      replaceChildRows(
        client,
        'hotels',
        userId,
        t.id,
        (bundle.hotels || []).map((h) => ({
          id: h.id,
          user_id: userId,
          trip_id: t.id,
          hotel_name: h.hotelName,
          address: h.address,
          phone: h.phone,
          check_in_date: h.checkInDate,
          check_in_time: h.checkInTime,
          check_out_date: h.checkOutDate,
          check_out_time: h.checkOutTime,
          confirmation_no: h.confirmationNo,
          room_type: h.roomType,
          breakfast_included: h.breakfastIncluded,
          guest_member_ids: h.guestMemberIds,
          payment_method: h.paymentMethod,
          currency: h.currency,
          total_amount_original: h.totalAmountOriginal,
          exchange_rate: h.exchangeRate,
          total_amount_krw: h.totalAmountKrw,
          file_id: h.fileId || null,
          file_name: h.fileName || null,
          notes: h.notes,
        }))
      ),
      replaceChildRows(
        client,
        'related_docs',
        userId,
        t.id,
        (bundle.relatedDocs || []).map((d) => ({
          id: d.id,
          user_id: userId,
          trip_id: t.id,
          category: d.category,
          title: d.title,
          description: d.description,
          file_id: d.fileId || null,
          file_name: d.fileName || null,
          created_at: d.createdAt,
        }))
      ),
    ]);

    // 5. 첨부파일 Private Storage (trip-files) 업로드
    const localFiles = await listFilesForTrip(t.id);
    let uploadedCount = 0;
    for (const f of localFiles) {
      const safeName = f.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `${userId}/${t.id}/${f.folder}/${f.id}_${safeName}`;
      const { error: upErr } = await client.storage.from('trip-files').upload(storagePath, f.blob, {
        contentType: f.mimeType,
        upsert: true,
      });
      if (upErr) throw upErr;

      const { error: metaErr } = await client.from('trip_files').upsert({
        id: f.id,
        user_id: userId,
        trip_id: t.id,
        folder: f.folder,
        file_name: f.fileName,
        mime_type: f.mimeType,
        size_bytes: f.sizeBytes,
        storage_path: storagePath,
      });
      if (metaErr) throw metaErr;
      uploadedCount++;
    }

    return {
      ok: true,
      message: `클라우드 전체 동기화 완료 (출장 데이터 + 첨부파일 ${uploadedCount}개 업로드됨)`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `클라우드 업로드 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * 전체 로컬 데이터(기준표 + 주소록 + 모든 출장 + 첨부파일) → Supabase Push
 */
export async function pushAllLocalToSupabase(): Promise<{ ok: boolean; message: string }> {
  try {
    const { client, userId } = await requireAuth();
    const [policies, directory, bundles] = await Promise.all([
      listAllowancePolicies(),
      listMemberDirectory(),
      listTripBundles(),
    ]);

    if (policies.length > 0) {
      const { error } = await client.from('allowance_policies').upsert(
        policies.map((p) => ({
          id: p.id,
          user_id: userId,
          rank: p.rank,
          region_grade: p.regionGrade,
          currency: p.currency,
          daily_allowance: p.dailyAllowance,
          meal_allowance: p.mealAllowance,
          meal_type: p.mealType || 'cap',
          lodging_allowance: p.lodgingAllowance,
          lodging_type: p.lodgingType,
          prep_allowance: p.prepAllowance,
          notes: p.notes,
        }))
      );
      if (error) throw error;
    }

    if (directory.length > 0) {
      const { error } = await client.from('member_directory').upsert(
        directory.map((d) => ({
          id: d.id,
          user_id: userId,
          name_kr: d.nameKr,
          name_en: d.nameEn,
          department: d.department,
          rank: d.rank,
          phone: d.phone,
          email: d.email,
          emergency_contact: d.emergencyContact,
          notes: d.notes,
        }))
      );
      if (error) throw error;
    }

    for (const b of bundles) {
      const res = await pushFullTripToSupabase(b);
      if (!res.ok) return res;
    }

    return {
      ok: true,
      message: `전체 클라우드 업로드 완료 (출장 ${bundles.length}건, 제수당 기준 ${policies.length}건, 주소록 ${directory.length}명)`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `전체 업로드 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Supabase 클라우드 → 로컬 IndexedDB 전체 Pull (폰 ↔ PC 동기화)
 */
export async function pullAllFromSupabase(): Promise<{ ok: boolean; message: string }> {
  try {
    const { client, userId } = await requireAuth();

    const [polRes, dirRes, tripsRes] = await Promise.all([
      client.from('allowance_policies').select('*').eq('user_id', userId),
      client.from('member_directory').select('*').eq('user_id', userId),
      client.from('trips').select('*').eq('user_id', userId).order('start_date', { ascending: false }),
    ]);

    if (polRes.error) throw polRes.error;
    if (dirRes.error) throw dirRes.error;
    if (tripsRes.error) throw tripsRes.error;

    for (const row of polRes.data || []) {
      const p: AllowancePolicy = {
        id: row.id,
        rank: row.rank,
        regionGrade: row.region_grade,
        currency: row.currency,
        dailyAllowance: Number(row.daily_allowance),
        mealAllowance: Number(row.meal_allowance),
        mealType: row.meal_type === 'fixed' ? 'fixed' : 'cap',
        lodgingAllowance: Number(row.lodging_allowance),
        lodgingType: row.lodging_type,
        prepAllowance: Number(row.prep_allowance),
        notes: row.notes || '',
      };
      await saveAllowancePolicy(p);
    }

    for (const row of dirRes.data || []) {
      const d: MemberDirectoryEntry = {
        id: row.id,
        nameKr: row.name_kr,
        nameEn: row.name_en || '',
        department: row.department || '',
        rank: row.rank || '',
        phone: row.phone || '',
        email: row.email || '',
        emergencyContact: row.emergency_contact || '',
        notes: row.notes || '',
      };
      await saveMemberDirectoryEntry(d);
    }

    const tripRows = tripsRes.data || [];
    let downloadedFiles = 0;

    for (const tr of tripRows) {
      const tid = tr.id as string;
      const [
        memRes,
        appRes,
        passRes,
        fltRes,
        hotelRes,
        noteRes,
        schedRes,
        routeRes,
        restRes,
        minRes,
        expRes,
        allowRes,
        repRes,
        docRes,
        fileRes,
      ] = await Promise.all([
        client.from('trip_members').select('*').eq('trip_id', tid),
        client.from('trip_applications').select('*').eq('trip_id', tid).maybeSingle(),
        client.from('passports').select('*').eq('trip_id', tid),
        client.from('flights').select('*').eq('trip_id', tid),
        client.from('hotels').select('*').eq('trip_id', tid),
        client.from('entry_notes').select('*').eq('trip_id', tid),
        client.from('schedules').select('*').eq('trip_id', tid),
        client.from('routes').select('*').eq('trip_id', tid),
        client.from('restaurants').select('*').eq('trip_id', tid),
        client.from('meeting_minutes').select('*').eq('trip_id', tid),
        client.from('expenses').select('*').eq('trip_id', tid),
        client.from('trip_allowances').select('*').eq('trip_id', tid),
        client.from('trip_reports').select('*').eq('trip_id', tid).maybeSingle(),
        client.from('related_docs').select('*').eq('trip_id', tid),
        client.from('trip_files').select('*').eq('trip_id', tid),
      ]);

      const trip: Trip = {
        id: tid,
        title: tr.title,
        purpose: tr.purpose || '',
        destinationCountry: tr.destination_country || '',
        destinationCity: tr.destination_city || '',
        regionGrade: tr.region_grade,
        organization: tr.organization || '',
        startDate: tr.start_date,
        endDate: tr.end_date,
        status: tr.status,
        defaultCurrency: tr.default_currency || 'KRW',
        defaultExchangeRate: Number(tr.default_exchange_rate) || 1,
        advancePaymentKrw: Number(tr.advance_payment_krw) || 0,
        corpSubmitted: Boolean(tr.corp_submitted),
        personalSubmitted: Boolean(tr.personal_submitted),
        paymentCompleted: Boolean(tr.payment_completed),
        paymentDate: tr.payment_date || '',
        paymentAmountKrw: Number(tr.payment_amount_krw) || 0,
        archivedAt: tr.archived_at || '',
        archiveChecksum: tr.archive_checksum || '',
        cloudStorageCleaned: Boolean(tr.cloud_storage_cleaned),
        notes: tr.notes || '',
        settlementMeta: (tr.settlement_meta as Trip['settlementMeta']) || undefined,
        createdAt: tr.created_at,
        updatedAt: tr.updated_at,
      };

      const members: TripMember[] = (memRes.data || []).map((m) => ({
        id: m.id,
        tripId: tid,
        directoryId: m.directory_id || undefined,
        nameKr: m.name_kr,
        nameEn: m.name_en || '',
        department: m.department || '',
        rank: m.rank || '',
        role: m.role,
        phone: m.phone || '',
        email: m.email || '',
        emergencyContact: m.emergency_contact || '',
        notes: m.notes || '',
      }));

      const appFormData = (appRes.data?.form_data as Partial<TripApplication> | undefined) || {};
      const application: TripApplication = appRes.data
        ? {
            tripId: tid,
            documentNo: appRes.data.document_no || '',
            purposeDetail: appRes.data.purpose_detail || '',
            expectedOutline: appRes.data.expected_outline || '',
            remarks: appRes.data.remarks || '',
            status: appRes.data.status || 'draft',
            updatedAt: appRes.data.updated_at,
            ...appFormData,
          }
        : {
            tripId: tid,
            documentNo: '',
            purposeDetail: '',
            expectedOutline: '',
            remarks: '',
            status: 'draft',
            updatedAt: trip.updatedAt,
          };

      const passports: PassportRecord[] = (passRes.data || []).map((p) => ({
        id: p.id,
        tripId: tid,
        tripMemberId: p.trip_member_id || '',
        passportNumber: p.passport_number || '',
        englishName: p.english_name || '',
        issueDate: p.issue_date || '',
        expiryDate: p.expiry_date || '',
        fileId: p.file_id || undefined,
        fileName: p.file_name || undefined,
        notes: p.notes || '',
      }));

      const flights: FlightRecord[] = (fltRes.data || []).map((f) => ({
        id: f.id,
        tripId: tid,
        tripMemberId: f.trip_member_id || undefined,
        segmentType: f.segment_type,
        airline: f.airline || '',
        flightNo: f.flight_no || '',
        pnr: f.pnr || '',
        departureAirport: f.departure_airport || '',
        departureTerminal: f.departure_terminal || '',
        departureGate: f.departure_gate || '',
        departureTime: f.departure_time || '',
        arrivalAirport: f.arrival_airport || '',
        arrivalTerminal: f.arrival_terminal || '',
        arrivalGate: f.arrival_gate || '',
        arrivalTime: f.arrival_time || '',
        seatNo: f.seat_no || '',
        aircraftType: f.aircraft_type || '',
        seatLayout: f.seat_layout || '',
        baggageInfo: f.baggage_info || '',
        fileId: f.file_id || undefined,
        fileName: f.file_name || undefined,
        syncedScheduleId: f.synced_schedule_id || undefined,
      }));

      const entryNotes: EntryNoteItem[] = (noteRes.data || []).map((n) => ({
        id: n.id,
        tripId: tid,
        category: n.category,
        title: n.title,
        detail: n.detail || '',
        checked: Boolean(n.checked),
        pinned: Boolean(n.pinned),
      }));

      const schedules: ScheduleItem[] = (schedRes.data || []).map((s) => ({
        id: s.id,
        tripId: tid,
        date: s.date,
        startTime: s.start_time,
        endTime: s.end_time,
        type: s.type,
        title: s.title,
        location: s.location || '',
        address: s.address || '',
        participantIds: (s.participant_ids as string[]) || [],
        notes: s.notes || '',
        linkedFlightId: s.linked_flight_id || undefined,
        linkedRestaurantId: s.linked_restaurant_id || undefined,
      }));

      const routes: RouteSegment[] = (routeRes.data || []).map((r) => ({
        id: r.id,
        tripId: tid,
        date: r.date || '',
        origin: r.origin,
        destination: r.destination,
        mode: r.mode,
        durationMinutes: Number(r.duration_minutes) || 0,
        reservationNo: r.reservation_no || '',
        estimatedCostKrw: Number(r.estimated_cost_krw) || 0,
        fileId: r.file_id || undefined,
        fileName: r.file_name || undefined,
        notes: r.notes || '',
      }));

      const restaurants: RestaurantItem[] = (restRes.data || []).map((r) => ({
        id: r.id,
        tripId: tid,
        name: r.name,
        cuisine: r.cuisine || '',
        address: r.address || '',
        priceRange: r.price_range || '',
        tag: r.tag,
        recommendedMenu: r.recommended_menu || '',
        openingHours: r.opening_hours || '',
        reserved: Boolean(r.reserved),
        rating: Number(r.rating) || 0,
        notes: r.notes || '',
      }));

      const meetingMinutes: MeetingMinute[] = (minRes.data || []).map((m) => ({
        id: m.id,
        tripId: tid,
        scheduleId: m.schedule_id || undefined,
        title: m.title,
        date: m.date || '',
        startTime: m.start_time || '',
        location: m.location || '',
        internalAttendeeIds: (m.internal_attendee_ids as string[]) || [],
        externalAttendees: m.external_attendees || '',
        agenda: m.agenda || '',
        discussion: m.discussion || '',
        decisions: m.decisions || '',
        actionItems: (m.action_items as ActionItem[]) || [],
        transcript: m.transcript || '',
        audioFileId: m.audio_file_id || undefined,
        audioFileName: m.audio_file_name || undefined,
        audioDurationSec: m.audio_duration_sec ?? undefined,
        audioBookmarks: (m.audio_bookmarks as AudioBookmark[]) || [],
        attachments: (m.attachments as MeetingAttachment[]) || [],
        updatedAt: m.updated_at,
      }));

      const expenses: ExpenseItem[] = (expRes.data || []).map((e) => ({
        id: e.id,
        tripId: tid,
        date: e.date,
        settlementType: e.settlement_type,
        tripMemberId: e.trip_member_id || undefined,
        category: e.category,
        merchant: e.merchant || '',
        currency: e.currency || 'KRW',
        amountOriginal: Number(e.amount_original) || 0,
        exchangeRate: Number(e.exchange_rate) || 1,
        amountKrw: Number(e.amount_krw) || 0,
        krwManualOverride: Boolean(e.krw_manual_override),
        cardLabel: e.card_label || undefined,
        approvalNo: e.approval_no || undefined,
        attendees: e.attendees || undefined,
        scheduleId: e.schedule_id || undefined,
        purpose: e.purpose || '',
        receiptStatus: e.receipt_status,
        receiptFileId: e.receipt_file_id || undefined,
        receiptFileName: e.receipt_file_name || undefined,
        settlementStatus: e.settlement_status,
      }));

      const allowances: TripAllowanceItem[] = (allowRes.data || []).map((a) => ({
        id: a.id,
        tripId: tid,
        tripMemberId: a.trip_member_id,
        rank: a.rank || '',
        regionGrade: a.region_grade,
        daysCount: Number(a.days_count) || 1,
        nightsCount: Number(a.nights_count) || 0,
        currency: a.currency || 'KRW',
        exchangeRate: Number(a.exchange_rate) || 1,
        dailyUnit: Number(a.daily_unit) || 0,
        mealUnit: Number(a.meal_unit) || 0,
        lodgingUnit: Number(a.lodging_unit) || 0,
        prepAmount: Number(a.prep_amount) || 0,
        deductedMealDays: Number(a.deducted_meal_days) || 0,
        deductedLodgingNights: Number(a.deducted_lodging_nights) || 0,
        manualAdjustmentKrw: Number(a.manual_adjustment_krw) || 0,
        adjustmentReason: a.adjustment_reason || '',
        totalKrw: Number(a.total_krw) || 0,
        status: a.status,
      }));

      const repForm = (repRes.data?.form_data || {}) as Record<string, unknown>;
      const report: TripReport = repRes.data
        ? {
            tripId: tid,
            summary: repRes.data.summary || '',
            dailyHighlights: repRes.data.daily_highlights || '',
            meetingOutcomes: repRes.data.meeting_outcomes || '',
            followUpPlan: repRes.data.follow_up_plan || '',
            issuesAndSuggestions: repRes.data.issues_and_suggestions || '',
            status: repRes.data.status || 'draft',
            updatedAt: repRes.data.updated_at,
            destinationDisplay: (repForm.destinationDisplay as string | undefined) || undefined,
            officialBody: (repForm.officialBody as string | undefined) || undefined,
            reportDate: (repForm.reportDate as string | undefined) || undefined,
            reporterName: (repForm.reporterName as string | undefined) || undefined,
            formCode: (repForm.formCode as string | undefined) || undefined,
            companyFooter: (repForm.companyFooter as string | undefined) || undefined,
          }
        : {
            tripId: tid,
            summary: '',
            dailyHighlights: '',
            meetingOutcomes: '',
            followUpPlan: '',
            issuesAndSuggestions: '',
            status: 'draft',
            updatedAt: trip.updatedAt,
          };

      // 누락된 첨부파일만 클라우드 Storage에서 다운로드해 로컬 캐싱
      const filesMeta: StoredFileMeta[] = [];
      for (const fm of fileRes.data || []) {
        filesMeta.push({
          id: fm.id,
          tripId: tid,
          folder: fm.folder as FileFolder,
          fileName: fm.file_name,
          mimeType: fm.mime_type,
          sizeBytes: Number(fm.size_bytes) || 0,
          createdAt: fm.created_at,
        });
        const existingLocal = await getFileBlob(fm.id);
        if (!existingLocal && fm.storage_path) {
          const { data: dlBlob } = await client.storage.from('trip-files').download(fm.storage_path);
          if (dlBlob) {
            await saveFileBlob(tid, fm.folder as FileFolder, fm.file_name, dlBlob, fm.id);
            downloadedFiles++;
          }
        }
      }

      const hotels: HotelReservation[] = (hotelRes.data || []).map((h) => ({
        id: h.id,
        tripId: tid,
        hotelName: h.hotel_name,
        address: h.address || '',
        phone: h.phone || '',
        checkInDate: h.check_in_date || '',
        checkInTime: h.check_in_time || '15:00',
        checkOutDate: h.check_out_date || '',
        checkOutTime: h.check_out_time || '11:00',
        confirmationNo: h.confirmation_no || '',
        roomType: h.room_type || '',
        breakfastIncluded: Boolean(h.breakfast_included),
        guestMemberIds: (h.guest_member_ids as string[]) || [],
        paymentMethod: h.payment_method || 'corporate_card',
        currency: h.currency || 'KRW',
        totalAmountOriginal: Number(h.total_amount_original) || 0,
        exchangeRate: Number(h.exchange_rate) || 1,
        totalAmountKrw: Number(h.total_amount_krw) || 0,
        fileId: h.file_id || undefined,
        fileName: h.file_name || undefined,
        notes: h.notes || '',
      }));

      const relatedDocs: RelatedDocItem[] = (docRes.data || []).map((d) => ({
        id: d.id,
        tripId: tid,
        category: d.category || 'etc',
        title: d.title,
        description: d.description || '',
        fileId: d.file_id || undefined,
        fileName: d.file_name || undefined,
        createdAt: d.created_at,
      }));

      const bundle: TripBundle = {
        trip,
        members,
        application,
        passports,
        flights,
        hotels,
        entryNotes,
        schedules,
        routes,
        restaurants,
        meetingMinutes,
        expenses,
        allowances,
        report,
        relatedDocs,
        files: filesMeta,
      };
      await saveTripBundle(bundle);
    }

    return {
      ok: true,
      message: `클라우드에서 내려받기 완료 (출장 ${tripRows.length}건, 신규 첨부파일 ${downloadedFiles}개 수신)`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `클라우드 내려받기 실패: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * PC 백업 및 SHA-256 무결성 검증 완료 후 클라우드 원본 안전 삭제 (용량 확보)
 */
export async function purgeTripFromSupabase(
  tripId: string,
  mode: 'files_only' | 'full'
): Promise<{ ok: boolean; deletedFiles: number; message: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, deletedFiles: 0, message: '로컬 모드: 로컬에서만 정리되었습니다.' };

  const { data } = await client.auth.getUser();
  const userId = data.user?.id;
  if (!userId) return { ok: true, deletedFiles: 0, message: '미로그인 상태: 로컬에서만 정리되었습니다.' };

  try {
    const { data: fileRows } = await client
      .from('trip_files')
      .select('id, storage_path')
      .eq('user_id', userId)
      .eq('trip_id', tripId);

    const paths = (fileRows || []).map((r: { storage_path: string }) => r.storage_path).filter(Boolean);
    if (paths.length > 0) {
      await client.storage.from('trip-files').remove(paths);
    }
    await client.from('trip_files').delete().eq('user_id', userId).eq('trip_id', tripId);

    if (mode === 'full') {
      await client.from('trips').delete().eq('user_id', userId).eq('id', tripId);
      return {
        ok: true,
        deletedFiles: paths.length,
        message: `Supabase 클라우드에서 출장 DB와 파일 ${paths.length}개를 완전히 삭제해 용량을 확보했습니다.`,
      };
    }

    await client
      .from('trips')
      .update({ cloud_storage_cleaned: true, status: 'archived' })
      .eq('user_id', userId)
      .eq('id', tripId);

    return {
      ok: true,
      deletedFiles: paths.length,
      message: `Supabase Storage에서 파일 ${paths.length}개를 삭제했습니다 (텍스트 이력 유지).`,
    };
  } catch (err) {
    return {
      ok: false,
      deletedFiles: 0,
      message: `클라우드 정리 중 오류: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function replaceChildRows(
  client: NonNullable<ReturnType<typeof getSupabaseClient>>,
  table: string,
  userId: string,
  tripId: string,
  rows: Record<string, unknown>[]
) {
  const { error: delErr } = await client.from(table).delete().eq('user_id', userId).eq('trip_id', tripId);
  if (delErr) throw delErr;
  if (rows.length > 0) {
    const { error: insErr } = await client.from(table).insert(rows);
    if (insErr) throw insErr;
  }
}

export async function syncPolicyToSupabase(p: AllowancePolicy): Promise<void> {
  try {
    const { client, userId } = await requireAuth();
    await client.from('allowance_policies').upsert({
      id: p.id,
      user_id: userId,
      rank: p.rank,
      region_grade: p.regionGrade,
      currency: p.currency,
      daily_allowance: p.dailyAllowance,
      meal_allowance: p.mealAllowance,
      meal_type: p.mealType || 'cap',
      lodging_allowance: p.lodgingAllowance,
      lodging_type: p.lodgingType,
      prep_allowance: p.prepAllowance,
      notes: p.notes,
      updated_at: new Date().toISOString(),
    });
  } catch {
    // ignore offline/unauth errors
  }
}

export async function deletePolicyFromSupabase(id: string): Promise<void> {
  try {
    const { client, userId } = await requireAuth();
    await client.from('allowance_policies').delete().eq('user_id', userId).eq('id', id);
  } catch {
    // ignore offline/unauth errors
  }
}

export async function syncDirectoryToSupabase(d: MemberDirectoryEntry): Promise<void> {
  try {
    const { client, userId } = await requireAuth();
    await client.from('member_directory').upsert({
      id: d.id,
      user_id: userId,
      name_kr: d.nameKr,
      name_en: d.nameEn,
      department: d.department,
      rank: d.rank,
      phone: d.phone,
      email: d.email,
      emergency_contact: d.emergencyContact,
      notes: d.notes,
    });
  } catch {
    // ignore offline/unauth errors
  }
}

export async function deleteDirectoryFromSupabase(id: string): Promise<void> {
  try {
    const { client, userId } = await requireAuth();
    await client.from('member_directory').delete().eq('user_id', userId).eq('id', id);
  } catch {
    // ignore offline/unauth errors
  }
}

