<?php
// Keep the original encoding and order of LIFF parameters across the redirect.
$query = $_SERVER['QUERY_STRING'] ?? '';
header('Location: /index.html' . ($query === '' ? '' : '?' . $query), true, 302);
exit;
