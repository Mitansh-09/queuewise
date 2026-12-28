-- Walk-ins may be registered by staff before the customer has an account.
alter table public.appointments
  alter column patient_id drop not null,
  add constraint appointments_online_requires_patient
    check (source = 'walk_in' or patient_id is not null);
