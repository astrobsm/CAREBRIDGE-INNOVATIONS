import{b0 as w,t as D,d as s}from"./bootEmr-CrGa1CMV.js";import{b as u,a as i,c as N}from"./clinicLocations-BIpSlRvU.js";import{a as p,w as f}from"./timetable-DZj62SjT.js";function $(e,t){var r,l,d,m;const a=w(),n=(t==null?void 0:t.weekStartsOn)??((l=(r=t==null?void 0:t.locale)==null?void 0:r.options)==null?void 0:l.weekStartsOn)??a.weekStartsOn??((m=(d=a.locale)==null?void 0:d.options)==null?void 0:m.weekStartsOn)??0,o=D(e),c=o.getDay(),h=(c<n?-7:0)+6-(c-n);return o.setDate(o.getDate()+h),o.setHours(23,59,59,999),o}const b={confirmed:"Booked",checked_in:"Checked in",completed:"Attended",no_show:"No show",cancelled:"Cancelled",rescheduled:"Rescheduled"},y={confirmed:"bg-blue-100 text-blue-700",checked_in:"bg-amber-100 text-amber-700",completed:"bg-green-100 text-green-700",no_show:"bg-red-100 text-red-700",cancelled:"bg-gray-100 text-gray-500",rescheduled:"bg-purple-100 text-purple-700"};async function A(e,t){const a=new Date,n={status:t,updatedAt:a};switch(t){case"checked_in":n.checkedInAt=a;break;case"completed":n.completedAt=a;break;case"cancelled":n.cancelledAt=a;break}await s.publicClinicBookings.update(e.id,n)}async function C(e){const t=new Date;await s.publicClinicBookings.update(e.id,{confirmationSentAt:t,updatedAt:t})}async function g(e,t,a){return(await s.publicClinicBookings.where("[hospitalCode+appointmentDate+timeSlot]").equals([e.hospitalCode,t,a]).toArray().catch(()=>[])).some(o=>o.id!==e.id&&(o.status==="confirmed"||o.status==="checked_in"))}async function k(e,t,a,n){await s.publicClinicBookings.update(e.id,{appointmentDate:t,timeSlot:a,slotEndTime:N(a,n),confirmationSentAt:void 0,updatedAt:new Date})}function E(e){const t=encodeURIComponent(`⏰ APPOINTMENT REMINDER

Dear ${e.fullName},

This is a reminder for your upcoming appointment:

📋 Reference: ${e.bookingNumber}
🏥 Hospital: ${e.hospitalName}
📅 Date: ${u(p(e.appointmentDate))}
🕐 Time: ${i(e.timeSlot)} - ${i(e.slotEndTime)}

⚠️ Please arrive within 5 minutes of your scheduled time.

CareBridge Health`);return`https://wa.me/${f(e.phoneNumber)}?text=${t}`}function B(e){const t=encodeURIComponent(`✅ APPOINTMENT CONFIRMED

Dear ${e.fullName},

Your appointment is confirmed:

📋 Reference: ${e.bookingNumber}
🏥 Hospital: ${e.hospitalName}
📅 Date: ${u(p(e.appointmentDate))}
🕐 Time: ${i(e.timeSlot)} - ${i(e.slotEndTime)}

⚠️ Please arrive within 5 minutes of your scheduled time.

CareBridge Health`);return`https://wa.me/${f(e.phoneNumber)}?text=${t}`}export{b as O,y as a,B as b,g as c,C as d,$ as e,E as o,k as r,A as s};
