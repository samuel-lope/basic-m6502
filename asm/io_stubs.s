; ============================================================================
; Memory-Mapped I/O Stubs & Reset Vectors for Cloudflare Worker 6502 BASIC
; ============================================================================
; I/O Register Map ($D000-$D00F, intercepted by src/bus.ts):
;   $D000 (IO_OUTCH)  - Write: append ASCII byte to outputBuffer
;   $D001 (IO_INCH)   - Read:  pop ASCII byte from inputQueue (halts if empty)
;   $D002 (IO_STATUS) - Read:  bit 0 = input available, bit 1 = Ctrl-C/break
; ============================================================================

IO_OUTCH  = $D000
IO_INCH   = $D001
IO_STATUS = $D002

.segment "BIOS"

; ----------------------------------------------------------------------------
; CHROUT: Output character in A to serial terminal ($D000)
; Preserves A, X, Y.
; ----------------------------------------------------------------------------
CHROUT:
        sta     IO_OUTCH
        rts

; ----------------------------------------------------------------------------
; CHRIN: Read character from serial input ($D001) into A
; When inputQueue is empty, reading IO_INCH signals the emulator to pause
; execution cleanly until the next HTTP/WebSocket input arrives.
; ----------------------------------------------------------------------------
CHRIN:
        lda     IO_INCH
        rts

; ----------------------------------------------------------------------------
; ISCNTC_BIOS: Check if Ctrl-C / Break was requested ($D002 bit 1)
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
; LOAD / SAVE stubs (not supported in serial Worker mode)
; ----------------------------------------------------------------------------
LOAD_STUB:
SAVE_STUB:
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
