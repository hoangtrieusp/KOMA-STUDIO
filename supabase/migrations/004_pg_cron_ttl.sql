DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname IN ('koma_ttl_user_events_60d', 'koma_ttl_cron_history_7d');

        PERFORM cron.schedule(
            'koma_ttl_user_events_60d',
            '15 3 * * *',
            $cmd$DELETE FROM public.user_events WHERE created_at < now() - interval '60 days';$cmd$
        );

        PERFORM cron.schedule(
            'koma_ttl_cron_history_7d',
            '30 3 * * *',
            $cmd$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';$cmd$
        );
    END IF;
END;
$$;
