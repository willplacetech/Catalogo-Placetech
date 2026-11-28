$skills = @(
    "brainstorming",
    "dispatching-parallel-agents",
    "writing-plans",
    "test-driven-development",
    "systematic-debugging",
    "verification-before-completion",
    "subagent-driven-development",
    "diagnosing-superpowers",
    "find-skills",
    "executing-plans",
    "finishing-a-development-branch",
    "grill-me",
    "using-superpowers",
    "using-git-worktrees",
    "ponytail",
    "security-review",
    "requesting-code-review",
    "receiving-code-review",
    "writing-skills",
    "hallmark",
    "modern-web-guidance",
    "entra-agent-id",
    "entra-app-registration",
    "azure-ai",
    "azure-kubernetes",
    "azure-storage",
    "microsoft-foundry",
    "kilo-config"
)

$continueSkills = "C:\Users\user\.continue\skills"
$agentsSkills = "C:\Users\user\.agents\skills"

foreach ($name in $skills) {
    $src = Join-Path $agentsSkills $name
    $dst = Join-Path $continueSkills $name
    if (Test-Path $src -PathType Container) {
        if (-not (Test-Path $dst)) {
            cmd /c mklink /D "`"$dst`"" "`"$src`""
            Write-Host "Linked: $name"
        } else {
            Write-Host "Already linked: $name"
        }
    } else {
        Write-Host "Not found: $name"
    }
}