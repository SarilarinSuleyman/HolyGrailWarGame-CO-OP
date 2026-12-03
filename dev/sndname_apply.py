"""소리 파일 이름을 쓰이는 상황대로 (11-25)
- 게임 안의 소리 이름(key)은 그대로 두고, 파일 이름만 바꾼다: SND_F[key] → assets/sound/<새 이름>.mp3
- 머리말: bgm_ 배경음악(반복) · sting_ 연출음(한 번) · sfx_ 효과음 · amb_ 분위기음
사용: python3 sndname_apply.py <game.html>
      python3 sndname_apply.py --rename <소리 폴더>   (옛 이름 파일을 새 이름으로 한 번 옮김)"""
import sys, os, re, json
MAP = {
 # 배경음악
 'lobby1': 'bgm_lobby_1', 'lobby2': 'bgm_lobby_2', 'lobby3': 'bgm_lobby_3', 'lobby4': 'bgm_lobby_4', 'lobby5': 'bgm_lobby_5',
 'life': 'bgm_life', 'day': 'bgm_war_day', 'night': 'bgm_war_night', 'battle': 'bgm_battle', 'final': 'bgm_final_battle',
 'black': 'bgm_black_grail', 'boss': 'bgm_black_grail_boss',
 'bxseal': 'bgm_beast_grail_sealed', 'bxdesc': 'bgm_beast_descended', 'kiara': 'bgm_beast_kiara_battle',
 'emiyafight': 'bgm_beast_kiara_battle_emiya', 'bbfight': 'bgm_bb_battle',
 'kgday': 'bgm_true_wish_days', 'kglast': 'bgm_true_wish_last_night', 'kgduel': 'bgm_true_wish_duel',
 'kgally': 'bgm_true_wish_ally_battle', 'kgbound': 'bgm_true_wish_epilogue',
 'epi': 'bgm_epilogue',
 'end_a': 'bgm_ending_grail_won', 'end_b': 'bgm_ending_survived', 'end_c': 'bgm_ending_loss',
 'end_d': 'bgm_ending_black_grail', 'end_e': 'bgm_ending_ordinary_life', 'end_f': 'bgm_ending_moon_cup',
 'end_g': 'bgm_ending_sweet_dream', 'end_kg': 'bgm_ending_true_wish_blade',
 # 태어나기
 'b_city': 'sting_birth_city', 'b_o_tree': 'sting_birth_origin_mage_family', 'b_o_church': 'sting_birth_origin_church',
 'b_o_exorcist': 'sting_birth_origin_exorcist', 'b_o_common': 'sting_birth_origin_ordinary', 'b_o_orphan': 'sting_birth_origin_orphan',
 'b_circ0': 'sting_birth_circuits_none', 'b_circ1': 'sting_birth_circuits_low', 'b_circ2': 'sting_birth_circuits_mid', 'b_circ3': 'sting_birth_circuits_high',
 'j_birth': 'sting_birth',
 # 성배전쟁
 'j_mark': 'sting_command_seal_appears', 'j_seal': 'sting_command_seal_use',
 'j_summon': 'sting_summon', 'j_summon_shadow': 'sting_summon_shadow', 'j_summon_berserk': 'sting_summon_berserker',
 'j_summon_avenger': 'sting_summon_avenger', 'j_summon_moon': 'sting_summon_moon_cancer', 'j_summon_ego': 'sting_summon_alter_ego', 'j_summon_bb': 'sting_summon_bb',
 'j_name': 'sting_true_name_revealed', 'j_ghost': 'sting_other_war_team_appears', 'j_lost': 'sting_servant_lost',
 'j_pierce_me': 'sting_np_clash_we_pierce', 'j_pierce_en': 'sting_np_clash_enemy_pierces', 'j_cancel': 'sting_np_clash_cancel',
 'j_defect': 'sting_servant_defects', 'j_defect_low': 'sting_servant_defects_low_trust', 'j_defect_hold': 'sting_servant_defect_held_back',
 'j_descent': 'sting_black_grail_descent', 'j_boss_in': 'sting_boss_entrance', 'j_boss_in_s': 'sting_boss_entrance_short',
 'j_boss_brk': 'sting_boss_ring_break', 'j_boss_brk_s': 'sting_boss_ring_break_short', 'j_boss2': 'sting_boss_phase2',
 # 비스트 Ⅲ/R
 'j_bx_seal': 'sting_beast_grail_sealed', 'j_bx_empty': 'sting_beast_grail_empty', 'j_bx_desc': 'sting_beast_descent',
 'j_bx_karma': 'sting_beast_descent_karma', 'j_bx_in': 'sting_beast_kiara_entrance', 'j_bx_in_s': 'sting_beast_kiara_entrance_short',
 'j_bx_brk': 'sting_beast_kiara_ring_break', 'j_bx_brk_s': 'sting_beast_kiara_ring_break_short', 'j_bx_p2': 'sting_beast_kiara_phase2',
 'j_bx_kp': 'sting_beast_kp_recovered', 'j_bx_free': 'sting_beast_melt_lip_freed', 'j_bx_conf': 'sting_beast_seal_split_confession',
 'j_bx_tear': 'sting_beast_seal_split_torn', 'j_bx_open': 'sting_beast_seal_split_unsealed', 'j_bx_order': 'sting_beast_subjugation_order',
 'j_bx_np': 'sting_beast_kiara_np_clash',
 # 본성 속 진심(검귀)
 'j_kg_in': 'sting_true_wish_reveal', 'j_kg_day1': 'sting_true_wish_day1', 'j_kg_day2': 'sting_true_wish_day2',
 'j_kg_day3': 'sting_true_wish_day3', 'j_kg_day4': 'sting_true_wish_day4',
 'j_kg_full_r': 'sting_true_wish_cup_full_swallowed', 'j_kg_full_g': 'sting_true_wish_cup_full_calm',
 'j_kg_back_a': 'sting_true_wish_backstab_unaware', 'j_kg_back_b': 'sting_true_wish_backstab_seal_stop',
 'j_kg_back_c': 'sting_true_wish_backstab_allowed', 'j_kg_back_h': 'sting_true_wish_backstab_before_ally',
 'j_kg_duel': 'sting_true_wish_duel_start', 'j_kg_mr': 'sting_true_wish_magic_resistance', 'j_kg_ally': 'sting_true_wish_ally_turns',
 # 결말
 'j_end_a': 'sting_ending_grail_won', 'j_end_b': 'sting_ending_survived', 'j_end_c': 'sting_ending_loss',
 'j_end_d': 'sting_ending_black_grail', 'j_end_e': 'sting_ending_ordinary_life', 'j_end_f': 'sting_ending_moon_cup',
 'j_end_g': 'sting_ending_sweet_dream', 'j_end_kg': 'sting_ending_true_wish',
 'j_end_dead': 'sting_ending_master_died', 'j_end_flood': 'sting_ending_flood',
 'j_end_bxm_me': 'sting_ending_moon_cup_me', 'j_end_bxm_live': 'sting_ending_moon_cup_live',
 'j_end_bxm_nobb': 'sting_ending_moon_cup_no_bb', 'j_end_bxm_voice': 'sting_ending_moon_cup_voice',
 'j_end_bxdream': 'sting_ending_sweet_dream_scene',
 'j_end_kgF': 'sting_ending_true_wish_backstab', 'j_end_kgS': 'sting_ending_true_wish_servant_blocks',
 'j_end_kgT': 'sting_ending_true_wish_together', 'j_end_kgN': 'sting_ending_true_wish_other',
 'j_farewell': 'sting_deathbed_farewell',
 # 효과음 · 전투
 'f_slash1': 'sfx_hit_slash_armor', 'f_slash2': 'sfx_hit_slash_flesh', 'f_thrust': 'sfx_hit_thrust',
 'f_blunt1': 'sfx_hit_blunt_club', 'f_blunt2': 'sfx_hit_blunt_mace', 'f_heavy': 'sfx_hit_heavy',
 'f_block1': 'sfx_block_blade', 'f_block2': 'sfx_block_heavy', 'f_block3': 'sfx_block_parry',
 'f_dodge': 'sfx_dodge', 'f_retreat': 'sfx_retreat', 'f_ambush': 'sfx_ambushed',
 'm_buff': 'sfx_magic_reinforce', 'm_hex': 'sfx_magic_hinder', 'm_ward': 'sfx_magic_ward', 'm_heal': 'sfx_magic_heal',
 # 효과음 · 화면
 'u_start': 'sfx_ui_start', 'u_choice': 'sfx_ui_choice', 'u_popup': 'sfx_ui_popup', 'u_button': 'sfx_ui_button',
 'u_ach': 'sfx_ui_achievement', 'u_ok': 'sfx_ui_check_success', 'u_ng': 'sfx_ui_check_fail', 'u_new': 'sfx_ui_new',
 'u_speed': 'sfx_ui_speed', 'u_pause': 'sfx_ui_pause',
 # 분위기
 'a_year': 'amb_new_year', 'a_night': 'amb_nightfall', 'a_dawn': 'amb_dawn',
}
assert len(set(MAP.values())) == len(MAP)
def sndfile(k): return MAP.get(k, k)   # 다른 적용 스크립트가 길이를 잴 때 쓴다
if __name__ != '__main__': pass
elif sys.argv[1] == '--rename':
    D = sys.argv[2]
    for k, v in MAP.items():
        a, b = os.path.join(D, k + '.mp3'), os.path.join(D, v + '.mp3')
        if os.path.exists(a): os.rename(a, b)
    print('renamed')
else:
    P = sys.argv[1]; s = open(P, encoding='utf-8').read()
    if 'const SND_F=' in s: print('이미 적용됨'); sys.exit(0)
    m = re.search(r"const SND_M=(\{.*?\});", s)
    M = json.loads(m.group(1)); miss = [k for k in M if k not in MAP]
    assert not miss, ('새 이름이 없는 소리', miss)
    s = s[:m.end()] + "\nconst SND_F=" + json.dumps({k: MAP[k] for k in M}, ensure_ascii=False, separators=(',', ':')) + "; // 파일 이름: 쓰이는 상황대로 (sndname 11-25)" + s[m.end():]
    o = "fetch('assets/sound/'+k+'.mp3')"
    assert s.count(o) == 1, s.count(o)
    s = s.replace(o, "fetch('assets/sound/'+(SND_F[k]||k)+'.mp3')")
    open(P, 'w', encoding='utf-8').write(s); print('sndname 적용', len(M))
