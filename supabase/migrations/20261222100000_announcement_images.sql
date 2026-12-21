-- Announcements can carry one photo or graphic.
-- Images live in the public "announcement-images" bucket, one folder per uploader.

ALTER TABLE public.hub_announcements
  ADD COLUMN image_url text CHECK (image_url IS NULL OR image_url ~* '^https://'),
  ADD COLUMN image_alt text CHECK (char_length(image_alt) <= 200);
GRANT UPDATE (image_url, image_alt) ON public.hub_announcements TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('announcement-images', 'announcement-images', true, 5242880,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Announcement images are public" ON storage.objects FOR SELECT
  USING (bucket_id = 'announcement-images');
CREATE POLICY "Leaders upload announcement images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'announcement-images'
    AND public.can_host_events(auth.uid())
    AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Leaders remove their own announcement images" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'announcement-images'
    AND ((storage.foldername(name))[1] = auth.uid()::text OR public.has_role(auth.uid(), 'admin')));
