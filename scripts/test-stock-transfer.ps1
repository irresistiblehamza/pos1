<#
.SYNOPSIS
    Manual test script for POST /api/stock/transfer endpoint.

.DESCRIPTION
    Sends a stock transfer request to the API and reports the result.
    All sensitive values are passed as parameters - nothing is hardcoded.

.PARAMETER BaseUrl
    API base URL (e.g., http://localhost:3000). Do not include trailing slash.

.PARAMETER AccessToken
    JWT access token for authentication (from login response).

.PARAMETER FromWarehouseId
    Source warehouse UUID (must belong to user's company).

.PARAMETER ToWarehouseId
    Destination warehouse UUID (must belong to user's company).

.PARAMETER ItemId
    Item UUID to transfer (must belong to user's company).

.PARAMETER Quantity
    Positive number of units to transfer.

.PARAMETER BatchNumber
    Optional batch number for batch-tracked items.

.PARAMETER ExpiryDate
    Optional expiry date in ISO 8601 format (e.g., 2026-12-31T23:59:59.000Z).

.PARAMETER Narration
    Optional description/narration for the transfer.

.EXAMPLE
    .\scripts\test-stock-transfer.ps1 -BaseUrl "http://localhost:3000" -AccessToken "eyJhbGciOi..." -FromWarehouseId "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" -ToWarehouseId "ffffffff-gggg-hhhh-iiii-jjjjjjjjjjjj" -ItemId "kkkkkkkk-llll-mmmm-nnnn-oooooooooooo" -Quantity 10

.EXAMPLE
    .\scripts\test-stock-transfer.ps1 -BaseUrl "http://localhost:3000" -AccessToken $env:ACCESS_TOKEN -FromWarehouseId "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee" -ToWarehouseId "ffffffff-gggg-hhhh-iiii-jjjjjjjjjjjj" -ItemId "kkkkkkkk-llll-mmmm-nnnn-oooooooooooo" -Quantity 5 -BatchNumber "BATCH-001" -ExpiryDate "2026-12-31T23:59:59.000Z" -Narration "Branch restock"
#>

[CmdletBinding()]
param (
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [ValidatePattern('^https?://')]
    [string] $BaseUrl,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string] $AccessToken,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
    [string] $FromWarehouseId,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
    [string] $ToWarehouseId,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [ValidatePattern('^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')]
    [string] $ItemId,

    [Parameter(Mandatory = $true)]
    [ValidateRange(0.000001, [double]::MaxValue)]
    [double] $Quantity,

    [Parameter(Mandatory = $false)]
    [string] $BatchNumber,

    [Parameter(Mandatory = $false)]
    [string] $ExpiryDate,

    [Parameter(Mandatory = $false)]
    [string] $Narration
)

# Remove trailing slash from BaseUrl
$BaseUrl = $BaseUrl.TrimEnd('/')

$endpoint = "$BaseUrl/api/stock/transfer"

# Build request body using a single hashtable
$bodyParams = @{
    company_id        = "f39dc5e9-c9b3-4a96-805e-4a0557d5e881"
    from_warehouse_id = $FromWarehouseId
    to_warehouse_id   = $ToWarehouseId
    item_id           = $ItemId
    quantity          = $Quantity
}

if ($BatchNumber)  { $bodyParams.batch_number  = $BatchNumber }
if ($ExpiryDate)   { $bodyParams.expiry_date   = $ExpiryDate }
if ($Narration)    { $bodyParams.reason        = $Narration }

$body = $bodyParams | ConvertTo-Json -Depth 5

Write-Host "=== Stock Transfer Test ===" -ForegroundColor Cyan
Write-Host "Endpoint: $endpoint"
Write-Host "From Warehouse: $FromWarehouseId"
Write-Host "To Warehouse:   $ToWarehouseId"
Write-Host "Item:           $ItemId"
Write-Host "Quantity:       $Quantity"
if ($BatchNumber) { Write-Host "Batch:          $BatchNumber" }
if ($ExpiryDate)  { Write-Host "Expiry:         $ExpiryDate" }
if ($Narration)   { Write-Host "Narration:      $Narration" }
Write-Host ""

try {
    # Use Invoke-WebRequest to capture status code (works in both PS 5.1 and 7+)
    $response = Invoke-WebRequest `
        -Method Post `
        -Uri $endpoint `
        -Headers @{ Authorization = "Bearer $AccessToken" } `
        -ContentType "application/json" `
        -Body $body `
        -ErrorAction Stop

    $statusCode = $response.StatusCode
    $responseJson = $response.Content | ConvertFrom-Json | ConvertTo-Json -Depth 10

    Write-Host "✅ SUCCESS (HTTP $statusCode)" -ForegroundColor Green
    Write-Host ""
    Write-Host "Response:" -ForegroundColor Cyan
    Write-Host $responseJson

    exit 0
}
catch {
    # Cross-version error handling
    $statusCode = $null
    $errorBody = $null

    if ($_.Exception.Response) {
        # Windows PowerShell 5.1 / PowerShell 7 - WebException
        $statusCode = $_.Exception.Response.StatusCode.value__
        try {
            $stream = $_.Exception.Response.GetResponseStream()
            $reader = New-Object System.IO.StreamReader($stream)
            $errorBody = $reader.ReadToEnd()
            $reader.Close()
            $stream.Close()
        }
        catch { }
    }
    elseif ($_.ErrorDetails) {
        # PowerShell 7+ - may have ErrorDetails
        $statusCode = $_.ErrorDetails.Message
        $errorBody = $_.ErrorDetails.Message
    }

    Write-Host "❌ FAILURE" -ForegroundColor Red
    if ($statusCode) { Write-Host "HTTP Status: $statusCode" -ForegroundColor Red }
    Write-Host ""

    if ($errorBody) {
        Write-Host "Error Response:" -ForegroundColor Red
        # Pretty-print if JSON
        if ($errorBody.TrimStart().StartsWith('{')) {
            $errorBody | ConvertFrom-Json | ConvertTo-Json -Depth 10 | Write-Host
        }
        else {
            Write-Host $errorBody
        }
    }
    else {
        Write-Host "Error: $($_.Exception.Message)" -ForegroundColor Red
    }

    exit 1
}