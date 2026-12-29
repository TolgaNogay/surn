// Package problem names what can go wrong for someone using the panel. The server
// sends only the code. The panel shows its text in the language of the reader,
// from "error.<code>" in web/lang.
package problem

type Code string

const (
	// Requests
	MailStartFailed    Code = "mail_start_failed"
	MailConfigFailed   Code = "mail_config_failed"
	AddonInstallFailed Code = "addon_install_failed"
	Internal           Code = "internal"
	UnknownAddress     Code = "unknown_address"
	CrossOrigin        Code = "cross_origin"
	JSONNeeded         Code = "json_needed"
	RequestUnreadable  Code = "request_unreadable"
	FormInvalid        Code = "form_invalid" // the fields say what is wrong
	NotFound           Code = "not_found"

	// Signing up and in
	RegistrationClosed Code = "registration_closed"
	LinkInvalid        Code = "link_invalid"
	SessionNeeded      Code = "session_needed"
	Forbidden          Code = "forbidden"
	TooManyAttempts    Code = "too_many_attempts" // comes with minutes
	LoginWrong         Code = "login_wrong"
	CodeNeeded         Code = "code_needed"
	CodeWrong          Code = "code_wrong"
	PasswordWrong      Code = "password_wrong"

	// Account
	FullNameMissing       Code = "full_name_missing"
	FullNameLong          Code = "full_name_long"
	UsernameInvalid       Code = "username_invalid"
	EmailInvalid          Code = "email_invalid"
	PasswordWeak          Code = "password_weak"
	PasswordLong          Code = "password_long"
	PasswordMismatch      Code = "password_mismatch"
	PhotoMissing          Code = "photo_missing"
	PhotoNotJPEG          Code = "photo_not_jpeg"
	PhotoUnreadable       Code = "photo_unreadable"
	TwoFactorOn           Code = "two_factor_on"
	TwoFactorRequired     Code = "two_factor_required"
	TwoFactorPolicyActive Code = "two_factor_policy_active"
	SecretInvalid         Code = "secret_invalid"
	AppCodeWrong          Code = "app_code_wrong"

	// Projects
	NameMissing     Code = "name_missing"
	NameLong        Code = "name_long"
	NameCharacters  Code = "name_characters"
	DescriptionLong Code = "description_long"
	NameTaken       Code = "name_taken"
	SlugInvalid     Code = "slug_invalid"
	RepoInvalid     Code = "repo_invalid"
	ImageInvalid    Code = "image_invalid"
	ComposeInvalid  Code = "compose_invalid"
	BranchInvalid   Code = "branch_invalid"
	DomainInvalid   Code = "domain_invalid"
	DomainTaken     Code = "domain_taken"
	PortInvalid     Code = "port_invalid"
	NotEmpty        Code = "not_empty"
	LastEnvironment Code = "last_environment"

	VariableName     Code = "variable_name"
	VariableReserved Code = "variable_reserved"
	VariableValue    Code = "variable_value"

	// Deployments
	DockerUnavailable   Code = "docker_unavailable"
	DeployCheckout      Code = "deploy_checkout"
	DeployNoBranch      Code = "deploy_no_branch"
	DeployNoDockerfile  Code = "deploy_no_dockerfile"
	DeployBuild         Code = "deploy_build"
	DeployStart         Code = "deploy_start"
	DeployCrashed       Code = "deploy_crashed"
	DeployUnhealthy     Code = "deploy_unhealthy"
	DeployInterrupted   Code = "deploy_interrupted"
	ProxyPortUsed       Code = "proxy_port_used"
	ProxyFailed         Code = "proxy_failed"
	DeploymentNotActive Code = "deployment_not_active"
	NotDeployed         Code = "not_deployed"
	CannotRollback      Code = "cannot_rollback"

	MountPathInvalid     Code = "mount_path_invalid"
	MountPathTaken       Code = "mount_path_taken"
	HealthPathInvalid    Code = "health_path_invalid"
	HealthTimeoutInvalid Code = "health_timeout_invalid"
	LimitsInvalid        Code = "limits_invalid"
	SSHKeyInvalid        Code = "ssh_key_invalid"
	SSHKeyInUse          Code = "ssh_key_in_use"
	FileNotFound         Code = "file_not_found"
	FileTooLarge         Code = "file_too_large"
	NotADirectory        Code = "not_a_directory"

	PanelURLInvalid     Code = "panel_url_invalid"
	TimezoneInvalid     Code = "timezone_invalid"
	IPv4Invalid         Code = "ipv4_invalid"
	IPv6Invalid         Code = "ipv6_invalid"
	IPListInvalid       Code = "ip_list_invalid"
	TargetListInvalid   Code = "target_list_invalid"
	CronInvalid         Code = "cron_invalid"
	ClientIDMissing     Code = "client_id_missing"
	ClientSecretMissing Code = "client_secret_missing"
	TenantInvalid       Code = "tenant_invalid"
	ClockSkewInvalid    Code = "clock_skew_invalid"
	OAuthFailed         Code = "oauth_failed"
	APIKeyMissing       Code = "api_key_missing"
	HostInvalid         Code = "host_invalid"
)
