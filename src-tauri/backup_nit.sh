#!/bin/bash

# 날짜 포맷: YYYYMMDD
TODAY=$(date +"%Y%m%d")

# 경로 설정
SRC_MONGO="/mongo-data"
SRC_NIT="/nit"
BACKUP_BASE="/NIT_backup"
BACKUP_DIR="${BACKUP_BASE}/${TODAY}"

# 백업 파일명
MONGO_TAR="mongo-data_${TODAY}.tar.gz"
NIT_TAR="nit_${TODAY}.tar.gz"

# 로그 출력
echo "=== NIT 백업 스크립트 시작 ==="
echo "날짜: ${TODAY}"
echo "백업 경로: ${BACKUP_DIR}"

# 백업 폴더 생성
mkdir -p "${BACKUP_DIR}"

# 압축 시작
echo "[1/3] /mongo-data 압축 중..."
tar -czf "${MONGO_TAR}" -C "/" "mongo-data"
echo "완료 → ${MONGO_TAR}"

echo "[2/3] /nit 압축 중..."
tar -czf "${NIT_TAR}" -C "/" "nit"
echo "완료 → ${NIT_TAR}"

# 압축된 파일 이동
echo "[3/3] 압축 파일 이동 중..."
mv "${MONGO_TAR}" "${NIT_TAR}" "${BACKUP_DIR}/"

# 완료 메시지
echo "=== 백업 완료 ==="
echo "저장 위치: ${BACKUP_DIR}"
ls -lh "${BACKUP_DIR}"

