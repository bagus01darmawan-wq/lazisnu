import { resolveOwnerNumber } from '../ownerNumber';
import { updateCanSchema } from '../../routes/admin/schemas';

describe('nomor pemilik dan alias lama', () => {
  it('menerima nomor kanonis atau alias lama', () => {
    expect(resolveOwnerNumber({ owner_whatsapp: '081234567890' })).toBe('081234567890');
    expect(resolveOwnerNumber(updateCanSchema.parse({ owner_phone: '081234567890' }))).toBe('081234567890');
    expect(resolveOwnerNumber({})).toBeUndefined();
  });

  it('menerima dua format yang setara tanpa mengubah format kanonis', () => {
    expect(resolveOwnerNumber({ owner_whatsapp: '081234567890', owner_phone: '+62 812-3456-7890' }))
      .toBe('081234567890');
  });

  it('menolak nomor berbeda dan teks yang tidak aman dibandingkan', () => {
    expect(() => resolveOwnerNumber({ owner_whatsapp: '081234567890', owner_phone: '089999999999' })).toThrow();
    expect(() => resolveOwnerNumber({ owner_whatsapp: '081234567890', owner_phone: '081234567890x' })).toThrow();
    expect(updateCanSchema.safeParse({ owner_phone: '123' }).success).toBe(false);
  });
});
