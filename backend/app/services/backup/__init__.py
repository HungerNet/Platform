"""Backups: every table and every uploaded file in one (encrypted) archive.

``service`` runs them on a schedule and applies retention, ``archive`` reads and writes the
files, ``s3`` keeps copies in a bucket (Cloudflare R2, or anything that speaks S3).
"""
