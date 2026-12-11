-- ACK idempoten untuk aksi Tidak Dijemput yang ditunda perangkat.
ALTER TABLE "assignments" ADD COLUMN "skip_operation_id" uuid;
