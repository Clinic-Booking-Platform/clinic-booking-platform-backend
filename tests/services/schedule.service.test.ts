import { describe, it, expect, vi, afterEach } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';
import {
    getSchedulesService,
    getScheduleByIdService,
    createScheduleService,
    bulkCreateScheduleService,
    updateScheduleService,
    deleteScheduleService,
} from '../../src/services/schedule/schedule.service.js';
import { AppointmentStatus } from '../../src/config/constant.js';

describe('schedule.service', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    describe('getSchedulesService', () => {
        it('trả về danh sách ca kèm current_number không tính lịch CANCELLED', async () => {
            prismaMock.schedule.count.mockResolvedValue(1);
            prismaMock.schedule.findMany.mockResolvedValue([
                {
                    id: 1,
                    doctor_id: 2,
                    date: new Date('2026-07-01T00:00:00.000Z'),
                    time_type: 'T1',
                    max_number: 10,
                    status: 'AVAILABLE',
                },
            ] as any);
            prismaMock.appointment.count.mockResolvedValue(4);

            const res = await getSchedulesService({ doctor_id: 2, date: '2026-07-01' });

            expect(res.schedules[0].current_number).toBe(4);
            expect(res.pagination.total).toBe(1);
        });
    });

    describe('getScheduleByIdService', () => {
        it('ném lỗi nếu ca làm việc không tồn tại', async () => {
            prismaMock.schedule.findUnique.mockResolvedValue(null);

            await expect(getScheduleByIdService(999)).rejects.toThrow('Ca làm việc không tồn tại');
        });
    });

    describe('createScheduleService', () => {
        it('ném lỗi nếu tạo lịch cho ngày trong quá khứ', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T03:00:00.000Z')); // 10:00 UTC+7 ngày 2026-06-10

            prismaMock.doctor.findUnique.mockResolvedValue({
                id: 2,
                deleted_at: null,
                user: { full_name: 'BS A' },
            } as any);

            await expect(
                createScheduleService({ doctor_id: 2, date: '2026-06-09', time_type: 'T1' })
            ).rejects.toThrow('Không thể tạo lịch làm việc cho ngày trong quá khứ');
        });

        it('ném lỗi nếu ca làm việc bị trùng lặp', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T03:00:00.000Z'));

            prismaMock.doctor.findUnique.mockResolvedValue({
                id: 2,
                deleted_at: null,
                user: { full_name: 'BS A' },
            } as any);
            prismaMock.schedule.findFirst.mockResolvedValue({ id: 5 } as any);

            await expect(
                createScheduleService({ doctor_id: 2, date: '2026-06-15', time_type: 'T1' })
            ).rejects.toThrow('Ca làm việc này đã tồn tại');
        });

        it('tạo ca mới thành công với max_number mặc định 10', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T03:00:00.000Z'));

            prismaMock.doctor.findUnique.mockResolvedValue({
                id: 2,
                deleted_at: null,
                user: { full_name: 'BS A' },
            } as any);
            prismaMock.schedule.findFirst.mockResolvedValue(null);
            prismaMock.schedule.create.mockResolvedValue({ id: 10 } as any);

            const res = await createScheduleService({
                doctor_id: 2,
                date: '2026-06-15',
                time_type: 'T2',
            });

            expect(res).toBe(true);
            expect(prismaMock.schedule.create).toHaveBeenCalledWith({
                data: {
                    doctor_id: 2,
                    date: new Date('2026-06-15T00:00:00.000Z'),
                    time_type: 'T2',
                    max_number: 10,
                    status: 'AVAILABLE',
                },
            });
        });
    });

    describe('bulkCreateScheduleService', () => {
        it('chỉ tạo các ca chưa tồn tại và trả về danh sách skipped', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T03:00:00.000Z'));

            prismaMock.doctor.findUnique.mockResolvedValue({ id: 2, deleted_at: null } as any);
            prismaMock.schedule.findMany.mockResolvedValue([{ time_type: 'T1' }] as any);
            prismaMock.schedule.create.mockResolvedValue({
                id: 20,
                time_type: 'T2',
                status: 'AVAILABLE',
            } as any);

            const res = await bulkCreateScheduleService({
                doctor_id: 2,
                date: '2026-06-15',
                time_types: ['T1', 'T2'],
            });

            expect(res.skipped).toEqual(['T1']);
            expect(res.created).toHaveLength(1);
            expect(prismaMock.schedule.create).toHaveBeenCalledTimes(1);
        });
    });

    describe('updateScheduleService', () => {
        it('ném lỗi nếu bác sĩ cố sửa ca làm việc của bác sĩ khác', async () => {
            prismaMock.schedule.findUnique.mockResolvedValue({ id: 1, doctor_id: 2 } as any);

            await expect(updateScheduleService(1, { max_number: 5 }, 99)).rejects.toThrow(
                'Bạn chỉ được cập nhật ca làm việc của chính mình'
            );
        });

        it('khi hủy ca (CANCELLED) sẽ tự động hủy toàn bộ lịch hẹn PENDING/CONFIRMED trong ca', async () => {
            const scheduleDate = new Date('2026-06-15T00:00:00.000Z');
            prismaMock.schedule.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                date: scheduleDate,
                time_type: 'T1',
            } as any);
            prismaMock.schedule.update.mockResolvedValue({ id: 1, status: 'CANCELLED' } as any);
            prismaMock.appointment.updateMany.mockResolvedValue({ count: 3 } as any);

            const res = await updateScheduleService(1, { status: 'CANCELLED' }, 2);

            expect(res.cancelled_appointments_count).toBe(3);
            expect(prismaMock.appointment.updateMany).toHaveBeenCalledWith({
                where: {
                    doctor_id: 2,
                    date: scheduleDate,
                    time_type: 'T1',
                    status: { in: [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED] },
                    deleted_at: null,
                },
                data: {
                    status: AppointmentStatus.CANCELLED,
                    deleted_at: expect.any(Date),
                },
            });
        });
    });

    describe('deleteScheduleService', () => {
        it('không cho xóa ca nếu đã có lịch hẹn liên kết', async () => {
            prismaMock.schedule.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                date: new Date('2026-06-15T00:00:00.000Z'),
                time_type: 'T1',
            } as any);
            prismaMock.appointment.findFirst.mockResolvedValue({ id: 10 } as any);

            await expect(deleteScheduleService(1)).rejects.toThrow(
                'Không thể xóa ca này vì đã có lịch hẹn liên kết'
            );
        });

        it('xóa cứng thành công khi không có lịch hẹn liên kết', async () => {
            prismaMock.schedule.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                date: new Date('2026-06-15T00:00:00.000Z'),
                time_type: 'T1',
            } as any);
            prismaMock.appointment.findFirst.mockResolvedValue(null);

            await expect(deleteScheduleService(1)).resolves.toBe(true);
            expect(prismaMock.schedule.delete).toHaveBeenCalledWith({ where: { id: 1 } });
        });
    });
});
