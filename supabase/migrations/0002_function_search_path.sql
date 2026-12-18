-- Cierra el aviso de search_path mutable en las funciones de trigger de 0001.
alter function public.enforce_group_member_limit() set search_path = public;
alter function public.reject_consent_logs_mutation() set search_path = public;
