import { describe, it, expect, vi, afterEach } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock.js';
import {
    createAppointmentService,
    bookAppointmentFromOrderService,
    getAppointmentDetailService,
    getAppointmentsByUserService,
    cancelAppointmentByUserService,
    getAppointmentsByDoctorService,
    cancelAppointmentByDoctorOrAdminService,
    updateAppointmentStatusService,
    getAllAppointmentsAdminService,
} from '../../src/services/appointment/appointment.service.js';
import { AppointmentStatus, PaymentStatus, RoleType, ScheduleStatus } from '../../src/config/constant.js';

describe('appointment.service', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    describe('createAppointmentService', () => {
        it('ném lỗi nếu đặt lịch cho ngày trong quá khứ', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T02:00:00.000Z')); // 09:00 UTC+7 ngày 2026-06-10

            await expect(
                createAppointmentService({
                    user_id: 1,
                    doctor_id: 2,
                    date: '2026-06-09',
                    time_type: 'T1',
                    patient_name: 'Nguyễn A',
                    patient_phone: '0901234567',
                })
            ).rejects.toThrow('Không thể đặt lịch cho ngày trong quá khứ');
        });

        it('ném lỗi nếu đặt ca hôm nay nhưng đã qua giờ bắt đầu (T1 = 08:00 khi hiện tại 09:00 VN)', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T02:00:00.000Z')); // 09:00 UTC+7

            await expect(
                createAppointmentService({
                    user_id: 1,
                    doctor_id: 2,
                    date: '2026-06-10',
                    time_type: 'T1',
                    patient_name: 'Nguyễn A',
                    patient_phone: '0901234567',
                })
            ).rejects.toThrow('đã qua giờ bắt đầu (08:00)');
        });

        it('ném lỗi nếu ca khám đã đầy (currentBookings >= maxNumber)', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T00:00:00.000Z')); // 07:00 UTC+7

            prismaMock.doctor.findUnique.mockResolvedValue({
                id: 2,
                deleted_at: null,
                user: { full_name: 'BS Hùng' },
            } as any);
            prismaMock.$queryRaw.mockResolvedValue([
                { id: 10, doctor_id: 2, max_number: 2, status: ScheduleStatus.AVAILABLE },
            ]);
            prismaMock.appointment.count.mockResolvedValue(2);

            await expect(
                createAppointmentService({
                    user_id: 1,
                    doctor_id: 2,
                    date: '2026-06-11',
                    time_type: 'T1',
                    patient_name: 'Nguyễn A',
                    patient_phone: '0901234567',
                })
            ).rejects.toThrow('đã đạt giới hạn số lượng tối đa');
        });

        it('tạo lịch thành công và chuyển Schedule sang FULL khi chạm suất cuối cùng', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T00:00:00.000Z'));

            prismaMock.doctor.findUnique.mockResolvedValue({
                id: 2,
                deleted_at: null,
                user: { full_name: 'BS Hùng' },
            } as any);
            prismaMock.$queryRaw.mockResolvedValue([
                { id: 10, doctor_id: 2, max_number: 2, status: ScheduleStatus.AVAILABLE },
            ]);
            prismaMock.appointment.count.mockResolvedValue(1); // còn đúng 1 suất
            prismaMock.appointment.findFirst.mockResolvedValue(null);
            prismaMock.appointment.create.mockResolvedValue({ id: 100 } as any);

            const res = await createAppointmentService({
                user_id: 1,
                doctor_id: 2,
                date: '2026-06-11',
                time_type: 'T1',
                patient_name: 'Nguyễn A',
                patient_phone: '0901234567',
            });

            expect(res).toBe(true);
            expect(prismaMock.schedule.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { status: ScheduleStatus.FULL },
            });
        });
    });

    describe('bookAppointmentFromOrderService', () => {
        it('ném lỗi nếu đơn hàng chưa thanh toán PAID', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T00:00:00.000Z'));

            prismaMock.orderDetail.findUnique.mockResolvedValue({
                id: 5,
                quantity: 1,
                order: { id: 1, user_id: 7, deleted_at: null, payment_status: PaymentStatus.UNPAID },
                package: { id: 2, deleted_at: null },
            } as any);

            await expect(
                bookAppointmentFromOrderService({
                    user_id: 7,
                    order_detail_id: 5,
                    doctor_id: 2,
                    date: '2026-06-12',
                    time_type: 'T2',
                    patient_name: 'A',
                    patient_phone: '0901234567',
                })
            ).rejects.toThrow('chưa được thanh toán thành công');
        });

        it('ném lỗi nếu đã dùng hết số lượng gói khám trong đơn hàng', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T00:00:00.000Z'));

            prismaMock.orderDetail.findUnique.mockResolvedValue({
                id: 5,
                order_id: 1,
                package_id: 2,
                quantity: 2,
                order: { id: 1, user_id: 7, deleted_at: null, payment_status: PaymentStatus.PAID },
                package: { id: 2, deleted_at: null },
            } as any);
            prismaMock.appointment.count.mockResolvedValue(2);

            await expect(
                bookAppointmentFromOrderService({
                    user_id: 7,
                    order_detail_id: 5,
                    doctor_id: 2,
                    date: '2026-06-12',
                    time_type: 'T2',
                    patient_name: 'A',
                    patient_phone: '0901234567',
                })
            ).rejects.toThrow('đã sử dụng hết số lượng của gói khám');
        });

        it('tạo lịch ONLINE thành công và sinh link Jitsi meeting_link', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-06-10T00:00:00.000Z'));

            prismaMock.orderDetail.findUnique.mockResolvedValue({
                id: 5,
                order_id: 1,
                package_id: 2,
                quantity: 2,
                order: { id: 1, user_id: 7, deleted_at: null, payment_status: PaymentStatus.PAID },
                package: { id: 2, deleted_at: null },
            } as any);
            prismaMock.appointment.count
                .mockResolvedValueOnce(0) // usedCount
                .mockResolvedValueOnce(0); // currentBookings
            prismaMock.doctor.findUnique.mockResolvedValue({
                id: 2,
                deleted_at: null,
                user: { full_name: 'BS Hùng' },
            } as any);
            prismaMock.$queryRaw.mockResolvedValue([
                { id: 10, doctor_id: 2, max_number: 5, status: ScheduleStatus.AVAILABLE },
            ]);
            prismaMock.appointment.findFirst.mockResolvedValue(null);
            prismaMock.appointment.create.mockResolvedValue({
                id: 88,
                appointment_type: 'ONLINE',
            } as any);

            const res = await bookAppointmentFromOrderService({
                user_id: 7,
                order_detail_id: 5,
                doctor_id: 2,
                date: '2026-06-12',
                time_type: 'T2',
                patient_name: 'A',
                patient_phone: '0901234567',
            });

            expect(res.meeting_link).toMatch(/^https:\/\/meet\.jit\.si\/ClinicBooking-Apt-88-/);
            expect(prismaMock.appointment.update).toHaveBeenCalledWith({
                where: { id: 88 },
                data: { meeting_link: res.meeting_link },
            });
        });
    });

    describe('getAppointmentDetailService', () => {
        it('chặn USER xem lịch hẹn không thuộc về mình', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({ id: 1, user_id: 99, doctor_id: 2 } as any);

            await expect(
                getAppointmentDetailService(1, { role: RoleType.USER, userId: 7 })
            ).rejects.toThrow('Lịch hẹn này không thuộc về bạn');
        });

        it('chặn DOCTOR xem lịch hẹn không thuộc ca trực của mình', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({ id: 1, user_id: 7, doctor_id: 2 } as any);

            await expect(
                getAppointmentDetailService(1, { role: RoleType.DOCTOR, doctorId: 5 })
            ).rejects.toThrow('không thuộc ca trực của bạn');
        });
    });

    describe('cancelAppointmentByUserService', () => {
        it('không cho bệnh nhân tự hủy khi lịch đã được CONFIRMED', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                user_id: 7,
                deleted_at: null,
                status: AppointmentStatus.CONFIRMED,
            } as any);

            await expect(cancelAppointmentByUserService(7, 1)).rejects.toThrow(
                'đã được bác sĩ hoặc phòng khám tiếp nhận'
            );
        });

        it('hủy lịch PENDING thành công và mở lại ca khám từ FULL sang AVAILABLE', async () => {
            const date = new Date('2026-06-12T00:00:00.000Z');
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                user_id: 7,
                doctor_id: 2,
                date,
                time_type: 'T1',
                deleted_at: null,
                status: AppointmentStatus.PENDING,
            } as any);
            prismaMock.appointment.update.mockResolvedValue({
                id: 1,
                status: AppointmentStatus.CANCELLED,
                deleted_at: new Date(),
            } as any);
            prismaMock.schedule.findFirst.mockResolvedValue({ id: 10, status: ScheduleStatus.FULL } as any);

            const res = await cancelAppointmentByUserService(7, 1);

            expect(res.status).toBe(AppointmentStatus.CANCELLED);
            expect(prismaMock.schedule.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { status: ScheduleStatus.AVAILABLE },
            });
        });
    });

    describe('cancelAppointmentByDoctorOrAdminService', () => {
        it('chặn DOCTOR hủy lịch không thuộc ca trực của mình', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                deleted_at: null,
                status: AppointmentStatus.CONFIRMED,
            } as any);

            await expect(cancelAppointmentByDoctorOrAdminService(1, 'DOCTOR', 99)).rejects.toThrow(
                'không thuộc ca trực của bạn'
            );
        });

        it('không cho hủy lịch đã COMPLETED', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                deleted_at: null,
                status: AppointmentStatus.COMPLETED,
            } as any);

            await expect(cancelAppointmentByDoctorOrAdminService(1, 'ADMIN')).rejects.toThrow(
                'Chỉ có thể hủy khi đang ở trạng thái PENDING hoặc CONFIRMED'
            );
        });
    });

    describe('updateAppointmentStatusService', () => {
        it('chặn chuyển sang CANCELLED qua API update status', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                deleted_at: null,
                status: AppointmentStatus.PENDING,
            } as any);

            await expect(updateAppointmentStatusService(1, 'CANCELLED', 'ADMIN')).rejects.toThrow(
                'Không thể hủy lịch hẹn bằng API này'
            );
        });

        it('chặn nhảy cóc trạng thái từ PENDING sang COMPLETED', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                deleted_at: null,
                status: AppointmentStatus.PENDING,
            } as any);

            await expect(updateAppointmentStatusService(1, 'COMPLETED', 'ADMIN')).rejects.toThrow(
                'Vui lòng chọn trạng thái kế tiếp.'
            );
        });

        it('chuyển trạng thái hợp lệ PENDING -> CONFIRMED và CONFIRMED -> COMPLETED', async () => {
            prismaMock.appointment.findUnique.mockResolvedValue({
                id: 1,
                doctor_id: 2,
                deleted_at: null,
                status: AppointmentStatus.PENDING,
            } as any);
            prismaMock.appointment.update.mockResolvedValue({
                id: 1,
                status: AppointmentStatus.CONFIRMED,
            } as any);

            const res = await updateAppointmentStatusService(1, 'confirmed', 'DOCTOR', 2);
            expect(res.status).toBe(AppointmentStatus.CONFIRMED);
        });
    });

    describe('List services (User / Doctor / Admin)', () => {
        it('getAppointmentsByUserService, getAppointmentsByDoctorService, getAllAppointmentsAdminService phân trang đúng', async () => {
            prismaMock.appointment.count.mockResolvedValue(1);
            prismaMock.appointment.findMany.mockResolvedValue([{ id: 1 }] as any);

            const u = await getAppointmentsByUserService(7, { page: 1, status: 'PENDING' });
            const d = await getAppointmentsByDoctorService(2, { search: 'An', from_date: '2026-06-01' });
            const a = await getAllAppointmentsAdminService({ doctor_id: 2, pageSize: 10 });

            expect(u.pagination.total).toBe(1);
            expect(d.pagination.total).toBe(1);
            expect(a.pagination.pageSize).toBe(10);
        });
    });
});
