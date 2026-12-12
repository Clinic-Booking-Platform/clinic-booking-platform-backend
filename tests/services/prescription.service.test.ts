import { describe, it, expect } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';
import {
    getPrescriptionByMedicalRecordService,
    createPrescriptionService,
    updatePrescriptionService,
    deletePrescriptionItemService,
} from '../../src/services/prescription/prescription.service.js';
import { MedicalRecordStatus, RoleType } from '../../src/config/constant.js';

describe('prescription.service', () => {
    describe('getPrescriptionByMedicalRecordService', () => {
        it('chặn USER xem đơn thuốc khi bệnh án chưa ký (DRAFT)', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                appointment: { user_id: 7, doctor_id: 2 },
                prescriptions: [],
            } as any);

            await expect(
                getPrescriptionByMedicalRecordService(10, { role: RoleType.USER, userId: 7 })
            ).rejects.toThrow('Bác sĩ đang trong quá trình thăm khám và kê đơn');
        });

        it('chặn USER xem đơn thuốc của bệnh nhân khác', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.SIGNED,
                appointment: { user_id: 99, doctor_id: 2 },
                prescriptions: [],
            } as any);

            await expect(
                getPrescriptionByMedicalRecordService(10, { role: RoleType.USER, userId: 7 })
            ).rejects.toThrow('Đơn thuốc này không thuộc về bạn');
        });

        it('trả về đơn thuốc khi USER xem hồ sơ đã SIGNED của chính mình', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                record_code: 'BA20260601-001',
                diagnosis: 'Cảm cúm',
                status: MedicalRecordStatus.SIGNED,
                appointment: { user_id: 7, doctor_id: 2 },
                prescriptions: [{ id: 1, medicine_name: 'Paracetamol' }],
            } as any);

            const res = await getPrescriptionByMedicalRecordService(10, {
                role: RoleType.USER,
                userId: 7,
            });

            expect(res.medical_record.id).toBe(10);
            expect(res.prescriptions).toHaveLength(1);
        });
    });

    describe('createPrescriptionService', () => {
        it('ném lỗi nếu bệnh án chưa có chẩn đoán', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                diagnosis: '   ',
                appointment: { doctor_id: 2 },
                prescriptions: [],
            } as any);

            await expect(
                createPrescriptionService(2, 10, {
                    items: [{ medicine_name: 'Para', dosage: '500mg', quantity: 10, unit: 'Viên' }],
                })
            ).rejects.toThrow('Hồ sơ bệnh án chưa có chẩn đoán');
        });

        it('ném lỗi nếu bệnh án đã có đơn thuốc trước đó', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                diagnosis: 'Cảm cúm',
                appointment: { doctor_id: 2 },
                prescriptions: [{ id: 1 }],
            } as any);

            await expect(
                createPrescriptionService(2, 10, {
                    items: [{ medicine_name: 'Para', dosage: '500mg', quantity: 10, unit: 'Viên' }],
                })
            ).rejects.toThrow('Hồ sơ bệnh án này đã có đơn thuốc');
        });

        it('kê đơn thuốc thành công khi bệnh án DRAFT và có chẩn đoán', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                diagnosis: 'Cảm cúm',
                appointment: { doctor_id: 2 },
                prescriptions: [],
            } as any);

            const res = await createPrescriptionService(2, 10, {
                items: [
                    {
                        medicine_name: 'Paracetamol 500mg',
                        dosage: 'Sáng 1, tối 1',
                        quantity: 10,
                        unit: 'Viên',
                        instructions: 'Uống sau ăn',
                    },
                ],
            });

            expect(res).toBe(true);
            expect(prismaMock.prescriptionItem.createMany).toHaveBeenCalledWith({
                data: [
                    {
                        medical_record_id: 10,
                        medicine_name: 'Paracetamol 500mg',
                        dosage: 'Sáng 1, tối 1',
                        quantity: 10,
                        unit: 'Viên',
                        instructions: 'Uống sau ăn',
                    },
                ],
            });
        });
    });

    describe('updatePrescriptionService', () => {
        it('chặn điều chỉnh đơn thuốc khi bệnh án đã ký SIGNED', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.SIGNED,
                appointment: { doctor_id: 2 },
            } as any);

            await expect(
                updatePrescriptionService(2, 10, {
                    items: [{ medicine_name: 'Vitamin C', dosage: '1 viên/ngày', quantity: 10, unit: 'Viên' }],
                })
            ).rejects.toThrow('Hồ sơ bệnh án đã được ký xác nhận, không thể chỉnh sửa đơn thuốc');
        });

        it('xóa toàn bộ thuốc cũ và thêm danh sách thuốc mới khi bệnh án còn DRAFT', async () => {
            prismaMock.medicalRecord.findUnique.mockResolvedValue({
                id: 10,
                status: MedicalRecordStatus.DRAFT,
                appointment: { doctor_id: 2 },
            } as any);

            const res = await updatePrescriptionService(2, 10, {
                items: [{ medicine_name: 'Vitamin C', dosage: '1 viên/ngày', quantity: 10, unit: 'Viên' }],
            });

            expect(res).toBe(true);
            expect(prismaMock.prescriptionItem.deleteMany).toHaveBeenCalledWith({
                where: { medical_record_id: 10 },
            });
            expect(prismaMock.prescriptionItem.createMany).toHaveBeenCalledTimes(1);
        });
    });

    describe('deletePrescriptionItemService', () => {
        it('chặn xóa thuốc nếu bệnh án đã ký SIGNED', async () => {
            prismaMock.prescriptionItem.findUnique.mockResolvedValue({
                id: 5,
                medical_record: {
                    status: MedicalRecordStatus.SIGNED,
                    appointment: { doctor_id: 2 },
                },
            } as any);

            await expect(deletePrescriptionItemService(2, 5)).rejects.toThrow(
                'Hồ sơ bệnh án đã được ký xác nhận, không thể xóa thuốc khỏi đơn'
            );
        });

        it('xóa thuốc thành công khi đúng bác sĩ và bệnh án đang DRAFT', async () => {
            prismaMock.prescriptionItem.findUnique.mockResolvedValue({
                id: 5,
                medical_record: {
                    status: MedicalRecordStatus.DRAFT,
                    appointment: { doctor_id: 2 },
                },
            } as any);

            await expect(deletePrescriptionItemService(2, 5)).resolves.toBe(true);
            expect(prismaMock.prescriptionItem.delete).toHaveBeenCalledWith({ where: { id: 5 } });
        });
    });
});
