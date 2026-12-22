-- HATI-HATI: menghapus SEMUA tabel & data FastRep (tidak menghapus file di Storage).
-- Dipakai hanya untuk mengulang instalasi dari nol sebelum schema.sql + seed.sql.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from cron.job where jobname = 'fastrep-auto-selesai') then
    perform cron.unschedule('fastrep-auto-selesai');
  end if;
end $$;
drop view if exists v_reports;
drop table if exists automation_runs, automation_state, password_resets, votes, comments, status_history, report_media, followups, handlings,
  reports, renovations, assets, rooms, floors, buildings, categories, app_users cascade;
drop function if exists fr_stats(integer), fr_followup(bigint, bigint, text, text, jsonb),
  fr_complete_report(bigint, bigint, text, jsonb),
  fr_save_handling(bigint, bigint, text, text, integer, date, date, numeric, text, text),
  fr_create_report(bigint, boolean, bigint, bigint, text, smallint, text, text, date, jsonb),
  fr_insert_media(bigint, text, bigint, jsonb, bigint, bigint),
  fr_reports_sync_location(), fr_next_report_code(), fr_today(),
  fr_auto_close_reports(integer, text, bigint), fr_automation_info(),
  fr_reject_report(bigint, bigint, text), fr_unreject_report(bigint, bigint);
drop sequence if exists report_code_seq;
