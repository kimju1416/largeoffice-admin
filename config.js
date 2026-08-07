/**
 * 배포 설정 — 이 파일만 고치면 된다.
 *
 * API_URL: Apps Script 배포 후 받은 웹앱 주소 (…/exec 로 끝난다)
 *          Apps Script 편집기 → 배포 → 배포 관리 → 웹 앱 URL 복사
 * TENANT_BASE: 입주자에게 문자로 보낼 링크의 앞부분
 */
var CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbzRiB3RoQKIdF4ZV1Hlo1Mzzadl_31hNAh4Yjr_Jl7T6AYWuCSPIweh1-QzNzTg4ScT1g/exec',
  TENANT_BASE: location.origin + location.pathname.replace(/index\.html$/, '') + 'r.html'
};
