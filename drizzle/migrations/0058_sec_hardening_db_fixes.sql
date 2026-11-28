DROP POLICY IF EXISTS "own connection influence" ON public.connection_influence;
CREATE POLICY "read own connection influence" ON public.connection_influence FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.connection_influence FROM authenticated, anon;

REVOKE UPDATE ON public.channels FROM authenticated, anon;
GRANT UPDATE (name, slug, description, icon, image_url, category_id, region, sort_order, is_public, is_active, updated_at) ON public.channels TO authenticated;

CREATE OR REPLACE FUNCTION public.are_connected(_a uuid, _b uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT (auth.uid() IS NULL OR auth.uid() = _a OR auth.uid() = _b) AND EXISTS (
    SELECT 1 FROM public.connections
    WHERE status = 'accepted'
      AND ((requester_id = _a AND addressee_id = _b) OR (requester_id = _b AND addressee_id = _a))
  )
$function$;
REVOKE EXECUTE ON FUNCTION public.are_connected(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.are_connected(uuid,uuid) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.has_active_creator_subscription(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_active_creator_subscription(uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.can_create_arena_challenge(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT _user_id IS NOT NULL
    AND (auth.uid() IS NULL OR auth.uid() = _user_id)
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.user_bans b
      WHERE b.user_id = _user_id AND b.active AND (b.expires_at IS NULL OR b.expires_at > now())
    )
    AND EXISTS (
      SELECT 1 FROM public.user_roles r
      WHERE r.user_id = _user_id AND r.role IN ('admin'::app_role, 'business'::app_role, 'creator'::app_role)
    );
$function$;

DROP POLICY IF EXISTS creator_prices_insert_own ON public.creator_subscription_prices;
CREATE POLICY creator_prices_insert_own ON public.creator_subscription_prices FOR INSERT TO authenticated
  WITH CHECK (creator_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'creator'::app_role));
DROP POLICY IF EXISTS creator_prices_update_own ON public.creator_subscription_prices;
CREATE POLICY creator_prices_update_own ON public.creator_subscription_prices FOR UPDATE TO authenticated
  USING (creator_id = (SELECT auth.uid()))
  WITH CHECK (creator_id = (SELECT auth.uid()) AND public.has_role((SELECT auth.uid()), 'creator'::app_role));