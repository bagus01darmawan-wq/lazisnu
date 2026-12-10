import { createCanSchema, updateCanSchema, createAssignmentSchema, createOfficerSchema } from '../schemas';

describe('createCanSchema', () => {
  const validBody = {
    owner_name: 'Bapak Ahmad',
    owner_whatsapp: '081234567890',
  };

  it('menerima body minimal', () => {
    const result = createCanSchema.safeParse(validBody);
    expect(result.success).toBe(true);
  });

  it('menerima body dengan semua field opsional', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      branch_id: '00000000-0000-4000-8000-000000000001',
      dukuh_id: '00000000-0000-4000-8000-000000000002',
      rt: '01',
      rw: '02',
      owner_address: 'Jl. Merdeka No. 1',
      latitude: -6.2088,
      longitude: 106.8456,
      location_notes: 'Dekat masjid',
    });
    expect(result.success).toBe(true);
  });

  it('menolak nama field nomor lama saat membuat atau mengubah profil', () => {
    expect(() => createCanSchema.parse({ ...validBody, owner_phone: '081234567890' }))
      .toThrow('Gunakan owner_whatsapp');
    expect(() => updateCanSchema.parse({ owner_phone: '081234567890' }))
      .toThrow('Gunakan owner_whatsapp');
    expect(updateCanSchema.parse({ owner_whatsapp: '081234567890' }))
      .toMatchObject({ owner_whatsapp: '081234567890' });
  });

  it('menormalisasi owner_address kosong menjadi string kosong', () => {
    const result = createCanSchema.safeParse(validBody);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.owner_address).toBe('');
    }
  });

  it('menormalisasi owner_address null menjadi string kosong', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      owner_address: null,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.owner_address).toBe('');
    }
  });

  it('menerima branch_id kosong (string kosong di-preprocess jadi undefined)', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      branch_id: '',
    });
    expect(result.success).toBe(true);
  });

  it('menerima dukuh_id kosong', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      dukuh_id: '',
    });
    expect(result.success).toBe(true);
  });

  it('menolak owner_name kosong', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      owner_name: '',
    });
    expect(result.success).toBe(false);
  });

  it('menolak owner_whatsapp kurang dari 10 karakter', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      owner_whatsapp: '08123',
    });
    expect(result.success).toBe(false);
  });

  it('menolak owner_name lebih dari 100 karakter', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      owner_name: 'A'.repeat(101),
    });
    expect(result.success).toBe(false);
  });

  it('menolak branch_id bukan UUID', () => {
    const result = createCanSchema.safeParse({
      ...validBody,
      branch_id: 'not-uuid',
    });
    expect(result.success).toBe(false);
  });
});

describe('createOfficerSchema', () => {
  const validBody = {
    full_name: 'Petugas Baru',
    phone: '081234567890',
  };

  it('menerima body minimal tanpa dukuh_id', () => {
    const result = createOfficerSchema.safeParse(validBody);
    expect(result.success).toBe(true);
  });

  it('menerima dukuh_id UUID', () => {
    const result = createOfficerSchema.safeParse({
      ...validBody,
      dukuh_id: '00000000-0000-4000-8000-000000000002',
    });
    expect(result.success).toBe(true);
  });

  it('menerima dukuh_id kosong (di-preprocess jadi undefined)', () => {
    const result = createOfficerSchema.safeParse({
      ...validBody,
      dukuh_id: '',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dukuh_id).toBeUndefined();
    }
  });

  it('menerima dukuh_id null untuk melepas pemetaan', () => {
    const result = createOfficerSchema.safeParse({
      ...validBody,
      dukuh_id: null,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dukuh_id).toBeNull();
    }
  });

  it('menolak dukuh_id bukan UUID', () => {
    const result = createOfficerSchema.safeParse({
      ...validBody,
      dukuh_id: 'not-uuid',
    });
    expect(result.success).toBe(false);
  });
});

describe('createAssignmentSchema', () => {
  it('menerima body valid', () => {
    const result = createAssignmentSchema.safeParse({
      can_id: '00000000-0000-4000-8000-000000000001',
      officer_id: '00000000-0000-4000-8000-000000000002',
      period_year: 2026,
      period_month: 5,
    });
    expect(result.success).toBe(true);
  });

  it('menerima dengan backup_officer_id', () => {
    const result = createAssignmentSchema.safeParse({
      can_id: '00000000-0000-4000-8000-000000000001',
      officer_id: '00000000-0000-4000-8000-000000000002',
      backup_officer_id: '00000000-0000-4000-8000-000000000003',
      period_year: 2026,
      period_month: 5,
    });
    expect(result.success).toBe(true);
  });

  it('menolak period_year di bawah 2020', () => {
    const result = createAssignmentSchema.safeParse({
      can_id: '00000000-0000-4000-8000-000000000001',
      officer_id: '00000000-0000-4000-8000-000000000002',
      period_year: 2019,
      period_month: 5,
    });
    expect(result.success).toBe(false);
  });

  it('menolak period_month di luar 1-12', () => {
    const result = createAssignmentSchema.safeParse({
      can_id: '00000000-0000-4000-8000-000000000001',
      officer_id: '00000000-0000-4000-8000-000000000002',
      period_year: 2026,
      period_month: 13,
    });
    expect(result.success).toBe(false);
  });
});

