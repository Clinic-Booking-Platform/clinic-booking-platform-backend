import { describe, it, expect, vi, afterEach } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';
import {
    createMedicalRecordService,
    updateMedicalRecordService,
    signMedicalRecordService,
    getMedicalRecordDetailService,
    getMedicalRecordsByUserService,
    getMedicalRecordsByDoctorService,
    getAllMedicalRecordsAdminService,
} from '../../src/services/medical-record/medical-record.service.js';
import { AppointmentStatus, MedicalRecordStatus, RoleType } from '../../src/config/constant.js';

describe('medical-record.service', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    describe('createMedicalRecordService', () => {
        it('ném lỗi nếu lịch hẹn không thuộc ca trực của bác sĩ', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                status: AppointmentStatus.CONFIRMED,
                medical_record: null,
            } as any);

            await expect(
                createMedicalRecordService(99, { appointment_id: 1, diagnosis: 'Cảm cúm' })
            ).rejects.toThrow('Lịch hẹn này không thuộc ca trực của bạn');
        });

        it('ném lỗi nếu lịch hẹn chưa được CONFIRMED', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                status: AppointmentStatus.PENDING,
                medical_record: null,
            } as any);

            await expect(
                createMedicalRecordService(2, { appointment_id: 1, diagnosis: 'Cảm cúm' })
            ).rejects.toThrow('Chỉ có thể tạo hồ sơ bệnh án khi lịch hẹn đã được xác nhận.');
        });

        it('ném lỗi nếu lịch hẹn đã có bệnh án (quan hệ 1:1)', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                status: AppointmentStatus.CONFIRMED,
                medical_record: { id: 10, record_code: 'BA20260601-001' },
            } as any);

            await expect(
                createMedicalRecordService(2, { appointment_id: 1, diagnosis: 'Cảm cúm' })
            ).rejects.toThrow('Lịch hẹn này đã có hồ sơ bệnh án');
        });

        it('tạo bệnh án DRAFT kèm mã BA{YYYYMMDD}-{XXX} và attachments thành công', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-15T03:00:00.000Z')); // 20260615 UTC+7

            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                status: AppointmentStatus.CONFIRMED,
                appointment_type: 'OFFLINE',
                medical_record: null,
            } as any);
            prismaMock.medicalRecord.count.mockResolvedValue(4); // bản ghi thứ 5 -> 005
            prismaMock.medicalRecord.create.mockResolvedValue({ id: 55 } as any);

            const res = await createMedicalRecordService(2, {
                appointment_id: 1,
                diagnosis: 'Viêm họng cấp',
                attachments: [
                    { file_url: 'https://cdn/x.png', file_name: 'x.png', description: 'X-quang' },
                ],
            });

            expect(res).toBe(true);
            expect(prismaMock.medicalRecord.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    appointment_id: 1,
                    record_code: 'BA20260615-005',
                    diagnosis: 'Viêm họng cấp',
                    status: MedicalRecordStatus.DRAFT,
                }),
            });
            expect(prismaMock.medicalRecordAttachment.createMany).toHaveBeenCalledWith({
                data: [
                    {
                        medical_record_id: 55,
                        file_url: 'https://cdn/x.png',
                        file_name: 'x.png',
                        description: 'X-quang',
                    },
                ],
            });
        });
    });

    describe('updateMedicalRecordService', () => {
        it('chặn chỉnh sửa khi bệnh án đã ký SIGNED', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.SIGNED,
                appointment: { doctor_id: 2 },
            } as any);

            await expect(
                updateMedicalRecordService(2, 10, { diagnosis: 'Sửa lại' })
            ).rejects.toThrow('Hồ sơ bệnh án đã được ký xác nhận, không thể chỉnh sửa');
        });

        it('cập nhật bệnh án DRAFT và đồng bộ lại toàn bộ danh sách attachments', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                appointment: { doctor_id: 2 },
            } as any);

            const res = await updateMedicalRecordService(2, 10, {
                diagnosis: 'Viêm mũi dị ứng',
                attachments: [{ file_url: 'https://cdn/new.pdf', file_name: 'new.pdf' }],
            });

            expect(res).toBe(true);
            expect(prismaMock.medicalRecord.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { diagnosis: 'Viêm mũi dị ứng' },
            });
            expect(prismaMock.medicalRecordAttachment.deleteMany).toHaveBeenCalledWith({
                where: { medical_record_id: 10 },
            });
            expect(prismaMock.medicalRecordAttachment.createMany).toHaveBeenCalledTimes(1);
        });
    });

    describe('signMedicalRecordService', () => {
        it('ném lỗi nếu bệnh án đã được ký trước đó', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.SIGNED,
                appointment: { doctor_id: 2 },
            } as any);

            await expect(signMedicalRecordService(2, 10)).rejects.toThrow(
                'Hồ sơ bệnh án này đã được ký xác nhận trước đó'
            );
        });

        it('ký đóng bệnh án (SIGNED) đồng thời chuyển lịch hẹn sang COMPLETED trong transaction', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                appointment_id: 100,
                status: MedicalRecordStatus.DRAFT,
                appointment: { doctor_id: 2 },
            } as any);

            const res = await signMedicalRecordService(2, 10);

            expect(res).toBe(true);
            expect(prismaMock.medicalRecord.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: {
                    status: MedicalRecordStatus.SIGNED,
                    signed_at: expect.any(Date),
                },
            });
            expect(prismaMock.appointment.update).toHaveBeenCalledWith({
                where: { id: 100 },
                data: { status: AppointmentStatus.COMPLETED },
            });
        });
    });

    describe('getMedicalRecordDetailService', () => {
        it('chặn USER xem bệnh án chưa ký (DRAFT)', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                appointment: { user_id: 7, doctor_id: 2 },
            } as any);

            await expect(
                getMedicalRecordDetailService(10, { role: RoleType.USER, userId: 7 })
            ).rejects.toThrow('Hồ sơ bệnh án đang được bác sĩ thăm khám');
        });

        it('cho phép USER xem bệnh án của mình khi đã SIGNED', async () => {
            const mockRecord = {
                id: 10,
                status: MedicalRecordStatus.SIGNED,
                appointment: { user_id: 7, doctor_id: 2 },
            };
            prismaMock.medicalRecord.findUnique.mockResolvedValue(mockRecord as any);

            const res = await getMedicalRecordDetailService(10, { role: RoleType.USER, userId: 7 });
            expect(res.id).toBe(10);
        });

        it('chặn DOCTOR xem bệnh án không thuộc ca trực của mình', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                appointment: { user_id: 7, doctor_id: 2 },
            } as any);

            await expect(
                getMedicalRecordDetailService(10, { role: RoleType.DOCTOR, doctorId: 99 })
            ).rejects.toThrow('Bạn không có quyền xem hồ sơ bệnh án này');
        });
    });

    describe('List services (User / Doctor / Admin)', () => {
        it('getMedicalRecordsByUserService chỉ lọc các bệnh án đã SIGNED', async () => {
            prismaMock.medicalRecord.count.mockResolvedValue(1);
            prismaMock.medicalRecord.findMany.mockResolvedValue([{ id: 10 }] as any);

            const res = await getMedicalRecordsByUserService(7, { page: 1 });

            expect(prismaMock.medicalRecord.count).toHaveBeenCalledWith({
                where: {
                    appointment: { user_id: 7 },
                    status: MedicalRecordStatus.SIGNED,
                },
            });
            expect(res.pagination.total).toBe(1);
        });

        it('getMedicalRecordsByDoctorService và getAllMedicalRecordsAdminService hỗ trợ tìm kiếm', async () => {
            prismaMock.medicalRecord.count.mockResolvedValue(2);
            prismaMock.medicalRecord.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }] as any);

            const docRes = await getMedicalRecordsByDoctorService(2, { search: 'BA2026' });
            const adminRes = await getAllMedicalRecordsAdminService({ doctor_id: 2, search: 'Cảm' });

            expect(docRes.pagination.total).toBe(2);
            expect(adminRes.pagination.total).toBe(2);
        });
    });
});
