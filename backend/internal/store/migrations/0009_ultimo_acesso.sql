-- "Último acesso" passa a contar também quem continua conectado (cada renovação
-- da sessão) e o cadastro, não só o login com senha. Para as contas que já
-- existem, vale a sessão mais recente aberta pela própria pessoa (as abertas
-- pelo super admin com "entrar como" não contam).
UPDATE users SET last_login_at = (
  SELECT MAX(t.created_at) FROM refresh_tokens t WHERE t.user_id = users.id AND t.by_admin = ''
)
WHERE (SELECT MAX(t.created_at) FROM refresh_tokens t WHERE t.user_id = users.id AND t.by_admin = '') > COALESCE(last_login_at, 0);
