# Recordings: the storage bucket

Recordings never pass through the api. The browser puts them into a private bucket with an address that is signed for one
file and runs out after a few minutes, and it plays them the same way. Any storage that speaks S3 works.

## Setting up a bucket

1. Create one bucket for each environment. Keep it **private**: no public access, no public listing.
2. Create a key that may only read, write, list and delete in this bucket. Put it into `OBJECT_STORAGE_ACCESS_KEY` and
   `OBJECT_STORAGE_SECRET_KEY`, and the address of the storage into `OBJECT_STORAGE_ENDPOINT`.
3. Allow the web app, and only the web app, to talk to it (CORS):

   ```json
   [
     {
       "AllowedOrigins": ["https://the-address-of-the-web-app"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag", "Content-Length", "Content-Range"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

4. Give the web server the same address as `STORAGE_ORIGIN`. It becomes part of the content security policy. Without it the
   browser refuses to send or play a recording, and the console says `Refused to connect`.
5. Turn on encryption at rest, and turn versioning **off**. With versioning a deleted recording is not deleted.

## Checking it

Record ten seconds in SOLO with "Keep the recording" off. After the report the file must be gone from the bucket. Then do the
same with it on, play it in the replay, delete it there, and look again.

On a computer without Docker, `npm run dev` starts `infra/scripts/local-storage.mjs` instead. It keeps files in memory only.
