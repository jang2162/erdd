import {
  Alert,
  Divider,
  Field,
  PasswordInput,
  PinInput,
  TextInput,
  type TextInputProps,
} from '@develma/ui'

export const PASSWORD_HINT = '12자 이상. 흔한 비밀번호는 사용할 수 없습니다.'
export const CONFIRM_MISMATCH = '비밀번호가 일치하지 않습니다'
/** 길이만 먼저 본다. 나머지 규칙은 서버가 보고 그 칸의 오류로 돌려준다. */
export const passwordProblem = (password: string): string | undefined =>
  [...password].length < 12 ? '비밀번호는 12자 이상입니다' : undefined

export function AuthField({
  label,
  error,
  hint,
  type,
  ...input
}: { label: string; error?: string | undefined; hint?: string; type?: 'email' | 'password' } & Omit<
  TextInputProps,
  'id' | 'type'
>) {
  return (
    <Field
      label={label}
      description={hint}
      isInvalid={error !== undefined}
      errorMessage={error !== undefined && <span role="alert">{error}</span>}
    >
      {type === 'password' ? <PasswordInput {...input} /> : <TextInput type={type} {...input} />}
    </Field>
  )
}

/** 칸 하나의 것이 아닌 오류. */
export function FormError({ error }: { error?: string | undefined }) {
  return error ? (
    <Alert color="danger" live="assertive">
      {error}
    </Alert>
  ) : null
}

export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-ui-muted">
      <Divider className="flex-1" />
      또는
      <Divider className="flex-1" />
    </div>
  )
}

type CodeProps = {
  value: string
  onChange: (value: string) => void
  error?: string | undefined
  autoFocus?: boolean
}
export const CODE_MISSING = '6자리 코드를 입력하세요'
export const isShortCode = (code: string): boolean => code.replace(/\s/g, '').length < 6

export function CodeField({
  label,
  value,
  onChange,
  error,
  autoFocus = false,
}: CodeProps & { label: string }) {
  return (
    <Field
      label={label}
      isInvalid={error !== undefined}
      errorMessage={error !== undefined && <span role="alert">{error}</span>}
    >
      <PinInput length={6} value={value} onChange={onChange} autoFocus={autoFocus} />
    </Field>
  )
}

export function RecoveryCodeField({ value, onChange, error, autoFocus = false }: CodeProps) {
  return (
    <AuthField
      label="복구 코드"
      hint="복구 코드도 없으면 관리자에게 2단계 인증 초기화를 요청하세요."
      placeholder="XXXXX-XXXXX-XXXXX"
      className="font-mono"
      autoComplete="off"
      autoCapitalize="characters"
      spellCheck={false}
      autoFocus={autoFocus}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={error}
    />
  )
}
