[CmdletBinding()]
param(
    [switch]$ReadPairingCode,
    [switch]$Preflight,
    [switch]$NoToast,
    [ValidateRange(1, 65535)][int]$Port = 1223
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$senderId = 'VoronkaHR.BreakReminders'
$senderPath = 'HKCU:\Software\Classes\AppUserModelId\' + $senderId
$endpoint = 'http://127.0.0.1:{0}/voronkahr/api/breaks/desktop/device' -f $Port
$pollSeconds = 5

function Write-Status([string]$Value) {
    [Console]::Out.WriteLine($Value)
    [Console]::Out.Flush()
}

function Test-NotificationsAllowed {
    $settings = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\PushNotifications' -ErrorAction SilentlyContinue
    $policy = Get-ItemProperty -LiteralPath 'HKCU:\Software\Policies\Microsoft\Windows\CurrentVersion\PushNotifications' -ErrorAction SilentlyContinue
    $sender = Get-ItemProperty -LiteralPath ('HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\' + $senderId) -ErrorAction SilentlyContinue
    return ($settings.ToastEnabled -ne 0 -and $policy.NoToastApplicationNotification -ne 1 -and $sender.Enabled -ne 0)
}

function New-DesktopNotifier([bool]$RegisterIdentity) {
    if (-not [Environment]::UserInteractive) { throw 'FAILED' }
    if (-not (Test-NotificationsAllowed)) { throw 'NOTIFICATIONS_DISABLED' }

    $toast = $null
    $setting = $null
    try {
        if ($RegisterIdentity) {
            $null = New-Item -Path $senderPath -Force
            $null = New-ItemProperty -LiteralPath $senderPath -Name DisplayName -Value 'Воронка HR' -PropertyType String -Force
            $icon = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\public\icons\icon-192.png'))
            if ([IO.File]::Exists($icon)) {
                $null = New-ItemProperty -LiteralPath $senderPath -Name IconUri -Value $icon -PropertyType String -Force
            }
        }
        if (Test-Path -LiteralPath $senderPath) {
            $null = [Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]
            $null = [Windows.UI.Notifications.ToastNotifier,Windows.UI.Notifications,ContentType=WindowsRuntime]
            $null = [Windows.UI.Notifications.NotificationSetting,Windows.UI.Notifications,ContentType=WindowsRuntime]
            $null = [Windows.UI.Notifications.ToastNotification,Windows.UI.Notifications,ContentType=WindowsRuntime]
            $null = [Windows.Data.Xml.Dom.XmlDocument,Windows.Data.Xml.Dom.XmlDocument,ContentType=WindowsRuntime]
            $toast = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($senderId)
            $setting = [string]$toast.get_Setting()
        }
    } catch { $toast = $null }
    if ($toast -and $setting -ne 'Enabled') { throw 'NOTIFICATIONS_DISABLED' }
    if ($toast) { return [pscustomobject]@{ Kind = 'toast'; Instance = $toast } }

    # Windows Forms uses the current user's taskbar when unpackaged WinRT is unavailable.
    $sessionId = (Get-Process -Id $PID).SessionId
    $shell = Get-Process -Name explorer -ErrorAction SilentlyContinue | Where-Object SessionId -eq $sessionId | Select-Object -First 1
    if (-not $shell) { throw 'FAILED' }
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    $tray = New-Object System.Windows.Forms.NotifyIcon
    $tray.Icon = [System.Drawing.SystemIcons]::Information
    $tray.Text = 'Воронка HR'
    return [pscustomobject]@{ Kind = 'balloon'; Instance = $tray; VisibleUntil = [DateTime]::MinValue }
}

function Send-DeviceRequest($Client, [hashtable]$Payload, [string]$Token = '') {
    $request = [Net.Http.HttpRequestMessage]::new([Net.Http.HttpMethod]::Post, $endpoint)
    $response = $null
    try {
        $request.Content = [Net.Http.StringContent]::new(($Payload | ConvertTo-Json -Compress), [Text.Encoding]::UTF8, 'application/json')
        if ($Token) { $request.Headers.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $Token) }
        $response = $Client.SendAsync($request).GetAwaiter().GetResult()
        $status = [int]$response.StatusCode
        $body = $null
        if ($status -eq 200) {
            $json = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            if ($json.Length -le 8192) { $body = $json | ConvertFrom-Json }
        }
        return [pscustomobject]@{ Status = $status; Body = $body }
    } catch {
        return [pscustomobject]@{ Status = 0; Body = $null }
    } finally {
        if ($response) { $response.Dispose() }
        $request.Dispose()
    }
}

function Show-BreakNotification($Notifier, $Event) {
    if ($Notifier.Kind -eq 'test') { return }
    $title = 'Воронка HR · Начался перерыв'
    $name = ([string]$Event.title) -replace '[\x00-\x1f]', ' '
    if ($name.Length -gt 120) { $name = $name.Substring(0, 120) }
    $body = '{0}, {1}–{2} (UTC+5).' -f $name, $Event.start, $Event.end
    if ($Notifier.Kind -eq 'toast') {
        $document = New-Object Windows.Data.Xml.Dom.XmlDocument
        $safeTitle = [Security.SecurityElement]::Escape($title)
        $safeBody = [Security.SecurityElement]::Escape($body)
        $document.LoadXml(('<toast><visual><binding template="ToastGeneric"><text>{0}</text><text>{1}</text></binding></visual><audio silent="true"/></toast>' -f $safeTitle, $safeBody))
        $notice = [Windows.UI.Notifications.ToastNotification]::new($document)
        $Notifier.Instance.Show($notice)
    } else {
        $Notifier.Instance.Visible = $true
        $Notifier.Instance.ShowBalloonTip(10000, $title, $body, [System.Windows.Forms.ToolTipIcon]::Info)
        $Notifier.VisibleUntil = [DateTime]::UtcNow.AddSeconds(12)
    }
}

function Wait-Poll($Notifier) {
    if ($Notifier.Kind -ne 'balloon' -or -not $Notifier.Instance.Visible) {
        Start-Sleep -Seconds $pollSeconds
        return
    }
    $until = [DateTime]::UtcNow.AddSeconds($pollSeconds)
    while ([DateTime]::UtcNow -lt $until) {
        if ([DateTime]::UtcNow -ge $Notifier.VisibleUntil) {
            $Notifier.Instance.Visible = $false
            Start-Sleep -Milliseconds ([Math]::Max(0, [int]($until - [DateTime]::UtcNow).TotalMilliseconds))
            return
        }
        [System.Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 250
    }
}

$client = $null
$notifier = $null
$ready = $false
try {
    if ($Preflight) {
        if ($ReadPairingCode -or $NoToast) { throw 'FAILED' }
        $notifier = New-DesktopNotifier $false
        Write-Status 'READY'
        exit 0
    }
    if (-not $ReadPairingCode -or ($NoToast -and $Port -eq 1223)) { throw 'FAILED' }
    $code = [Console]::In.ReadLine()
    if ($code -notmatch '^[A-Za-z0-9_-]{6,128}$') { throw 'FAILED' }
    $notifier = if ($NoToast) { [pscustomobject]@{ Kind = 'test'; Instance = $null } } else { New-DesktopNotifier $true }

    Add-Type -AssemblyName System.Net.Http
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.AllowAutoRedirect = $false
    $handler.UseCookies = $false
    $handler.UseProxy = $false
    $handler.UseDefaultCredentials = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(5)

    $pair = Send-DeviceRequest $client @{ action = 'pair'; code = $code }
    $code = $null
    if ($pair.Status -ne 200 -or [string]$pair.Body.token -notmatch '^[A-Za-z0-9_-]{32,128}$') { throw 'FAILED' }
    $token = [string]$pair.Body.token
    $expires = [DateTimeOffset]::Parse([string]$pair.Body.expiresAt, [Globalization.CultureInfo]::InvariantCulture)
    $pair = $null
    if ($expires -le [DateTimeOffset]::UtcNow) { throw 'FAILED' }
    Write-Status 'READY'
    $ready = $true

    while ([DateTimeOffset]::UtcNow -lt $expires) {
        if ($notifier.Kind -ne 'test' -and -not (Test-NotificationsAllowed)) { break }
        if ($notifier.Kind -eq 'toast' -and [string]$notifier.Instance.get_Setting() -ne 'Enabled') { break }
        $reply = Send-DeviceRequest $client @{ action = 'poll' } $token
        if ($reply.Status -eq 401 -or $reply.Status -eq 403) { break }
        if ($reply.Status -eq 200 -and $reply.Body.event) { Show-BreakNotification $notifier $reply.Body.event }
        Wait-Poll $notifier
    }
    exit 0
} catch {
    if (-not $ready) {
        if ($_.Exception.Message -eq 'NOTIFICATIONS_DISABLED') { Write-Status 'NOTIFICATIONS_DISABLED' }
        else { Write-Status 'FAILED' }
    }
    exit 1
} finally {
    $code = $null
    $token = $null
    if ($notifier -and $notifier.Kind -eq 'balloon') {
        $notifier.Instance.Visible = $false
        $notifier.Instance.Dispose()
    }
    if ($client) { $client.Dispose() }
}
