; ============================================================================
; Memory-Mapped I/O Stubs & Reset Vectors for Cloudflare Worker 6502 BASIC
; ============================================================================
; I/O Register Map ($FF00-$FF0F, intercepted by src/bus.ts):
;   $FF00 (IO_OUTCH)        - Write: append ASCII byte to outputBuffer
;   $FF01 (IO_INCH)         - Read:  pop ASCII byte from inputQueue (halts if empty)
;   $FF02 (IO_STATUS)       - Read:  bit 0 = input available, bit 1 = Ctrl-C/break
;   $FF03 (IO_FLASH_CMD)    - Write: 1=FILES, 2=SAVE, 3=LOAD, 4=KILL
;   $FF04 (IO_FLASH_STATUS) - Read:  0=OK, 1=NO_FLASH, 2=NOT_FOUND, 3=FULL, 4=ERR
;   $FF05 (IO_FLASH_NAME)   - Write: null-terminated filename bytes
; ============================================================================

IO_OUTCH        = $FF00
IO_INCH         = $FF01
IO_STATUS       = $FF02
IO_FLASH_CMD    = $FF03
IO_FLASH_STATUS = $FF04
IO_FLASH_NAME   = $FF05

.segment "BIOS"

; ----------------------------------------------------------------------------
; CHROUT: Output character in A to serial terminal ($FF00)
; Preserves A, X, Y.
; ----------------------------------------------------------------------------
CHROUT:
        sta     IO_OUTCH
        rts

; ----------------------------------------------------------------------------
; CHRIN: Read character from serial input ($FF01) into A
; When inputQueue is empty, reading IO_INCH signals the emulator to pause
; execution cleanly until the next HTTP/WebSocket input arrives.
; ----------------------------------------------------------------------------
CHRIN:
        lda     IO_INCH
        rts

; ----------------------------------------------------------------------------
; ISCNTC_BIOS: Check if Ctrl-C / Break was requested ($FF02 bit 1)
; Called via OSI's ISCNTC -> JMP MONISCNTC ($FFF1).
; If break bit is set, jump to BASIC's STOP routine; otherwise return.
; ----------------------------------------------------------------------------
ISCNTC_BIOS:
        pha
        lda     IO_STATUS
        and     #$02
        bne     @break_requested
        pla
        rts
@break_requested:
        pla
        jmp     STOP

; ----------------------------------------------------------------------------
; SEND_FLASH_NAME: Evaluate optional string argument and stream to IO_FLASH_NAME
; ----------------------------------------------------------------------------
SEND_FLASH_NAME:
        jsr     CHRGOT
        beq     @empty_name
        jsr     FRMEVL
        jsr     FRESTR          ; A = length, X = ptr lo, Y = ptr hi
        stx     INDEX
        sty     INDEX+1
        tax
        beq     @empty_name
        ldy     #$00
@copy_loop:
        lda     (INDEX),y
        sta     IO_FLASH_NAME
        iny
        dex
        bne     @copy_loop
@empty_name:
        lda     #$00
        sta     IO_FLASH_NAME
        rts

; ----------------------------------------------------------------------------
; Flash Memory BASIC Commands: FILES, SAVE, LOAD, KILL
; ----------------------------------------------------------------------------
FILES_STUB:
        lda     #$01
        sta     IO_FLASH_CMD
        rts

SAVE_STUB:
        jsr     SEND_FLASH_NAME
        lda     #$02
        sta     IO_FLASH_CMD
        rts

LOAD_STUB:
        jsr     SEND_FLASH_NAME
        lda     #$03
        sta     IO_FLASH_CMD
        rts

KILL_STUB:
        jsr     SEND_FLASH_NAME
        lda     #$04
        sta     IO_FLASH_CMD
        rts

; ----------------------------------------------------------------------------
; RESET / NMI / IRQ Handlers
; ----------------------------------------------------------------------------
RESET_HANDLER:
        sei
        cld
        ldx     #$FF
        txs
        jmp     COLD_START

NMI_HANDLER:
IRQ_HANDLER:
        rti

; ----------------------------------------------------------------------------
; OSI Monitor Jump Table ($FFEB-$FFF9) matching defines_osi.s
; ----------------------------------------------------------------------------
.segment "MONVEC"
        jmp     CHRIN           ; $FFEB: MONRDKEY
        jmp     CHROUT          ; $FFEE: MONCOUT
        jmp     ISCNTC_BIOS     ; $FFF1: MONISCNTC
        jmp     LOAD_STUB       ; $FFF4: LOAD
        jmp     SAVE_STUB       ; $FFF7: SAVE

; ----------------------------------------------------------------------------
; 6502 Hardware Vectors ($FFFA-$FFFF)
; ----------------------------------------------------------------------------
.segment "HWVEC"
        .word   NMI_HANDLER     ; $FFFA: NMI
        .word   RESET_HANDLER   ; $FFFC: RESET
        .word   IRQ_HANDLER     ; $FFFE: IRQ/BRK
