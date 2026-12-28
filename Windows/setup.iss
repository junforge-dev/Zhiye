[Setup]
AppId={{80C6AAE5-7F6C-42D9-9486-5B4E01F73879}
AppName=纸页
AppVersion={#AppVersion}
AppVerName=纸页 {#AppVersion}
AppPublisher=junforge-dev
AppPublisherURL=https://junforge-dev.github.io/Zhiye/
AppSupportURL=https://github.com/junforge-dev/Zhiye/issues
AppUpdatesURL=https://github.com/junforge-dev/Zhiye/releases
VersionInfoVersion={#AppVersion}.0
VersionInfoProductName=纸页
VersionInfoCompany=junforge-dev
DefaultDirName={localappdata}\Programs\Zhiye
DefaultGroupName=纸页
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
MinVersion=10.0.19045
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
SetupIconFile=..\dist\Zhiye.ico
UninstallDisplayIcon={app}\Zhiye.exe
OutputDir=..\dist\packages
OutputBaseFilename=Zhiye-{#AppVersion}-Windows-Setup
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

[Files]
Source: "..\dist\windows\Zhiye\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Tasks]
Name: desktopicon; Description: "创建桌面快捷方式"; GroupDescription: "快捷方式"

[Icons]
Name: "{autoprograms}\纸页"; Filename: "{app}\Zhiye.exe"; AppUserModelID: "Junforge.Zhiye"
Name: "{autodesktop}\纸页"; Filename: "{app}\Zhiye.exe"; Tasks: desktopicon; AppUserModelID: "Junforge.Zhiye"

[Run]
Filename: "{app}\Zhiye.exe"; Description: "打开纸页"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\Zhiye.exe"; Parameters: "--clear-review-schedule"; Flags: runhidden waituntilterminated; RunOnceId: "CancelReviewNotifications"

[Messages]
SetupAppTitle=安装纸页
SetupWindowTitle=安装 %1
WizardSelectDir=选择安装位置
SelectDirDesc=将 %1 安装到哪里？
SelectDirLabel3=安装程序将把 %1 安装到下列文件夹中。
SelectDirBrowseLabel=点击“下一步”继续。要选择其他文件夹，请点击“浏览”。
ButtonBack=上一步(&B)
ButtonNext=下一步(&N)
ButtonInstall=安装(&I)
ButtonCancel=取消
ButtonFinish=完成(&F)
ButtonBrowse=浏览(&B)…
WizardSelectTasks=选择附加任务
SelectTasksDesc=选择安装时要执行的任务。
SelectTasksLabel2=请选择安装 %1 时要执行的附加任务，然后点击“下一步”。
WizardReady=准备安装
ReadyLabel1=安装程序已准备好安装 %1。
ReadyLabel2a=点击“安装”开始安装，或点击“上一步”修改选项。
ReadyMemoDir=安装位置
ReadyMemoTasks=附加任务
WizardInstalling=正在安装
InstallingLabel=正在安装 %1，请稍候。
FinishedHeadingLabel=已成功安装 %1
FinishedLabelNoIcons=已将 %1 安装到你的电脑。
FinishedLabel=已将 %1 安装到你的电脑。可以通过快捷方式打开程序。
ClickFinish=点击“完成”退出安装程序。
ConfirmUninstall=确定要卸载 %1 吗？你的笔记和阅读偏好会保留。
UninstalledAll=已卸载 %1。
